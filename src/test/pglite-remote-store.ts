import type { SyncedDocument } from "@/lib/sync/documents";
import {
  RejectedDocumentError,
  RemoteError,
  type PullCursor,
  type PullPage,
  type PushOutcome,
  type RemoteDocumentStore,
  type RemoteRow,
} from "@/lib/sync/remote";
import type { SupabaseTestDatabase } from "./supabase-database";

// L'horloge du serveur en texte, à la microseconde, comme PostgREST la renvoie : un `Date`
// JavaScript la tronquerait à la milliseconde.
const SYNCED_AT = `to_char(synced_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"+00:00"')`;

interface Row {
  id: string;
  data: unknown;
  synced_at: string;
  [key: string]: unknown;
}

const toRemoteRow = (row: Row): RemoteRow => ({
  id: row.id,
  data: row.data,
  syncedAt: row.synced_at,
});

/**
 * La table `documents` pour les tests du moteur : le vrai SQL de la migration, exécuté par PGlite
 * sous l'identité d'un compte (sécurité par ligne, déclencheur « la plus récente gagne », horloge
 * du serveur). Fait ce que fait `SupabaseRemoteStore` par PostgREST.
 */
export class PgliteRemoteStore implements RemoteDocumentStore {
  private readonly server: SupabaseTestDatabase;
  private readonly sub: string;

  constructor(server: SupabaseTestDatabase, sub: string) {
    this.server = server;
    this.sub = sub;
  }

  async pull(kind: string, after: PullCursor | null, limit: number): Promise<PullPage> {
    const { rows } = await this.server.as<Row>(
      this.sub,
      `select id, data, ${SYNCED_AT} as synced_at from public.documents
        where kind = $1 ${after ? "and (documents.synced_at, id) > ($3::timestamptz, $4)" : ""}
        order by documents.synced_at, id
        limit $2`,
      after ? [kind, limit, after.syncedAt, after.id] : [kind, limit],
    );
    return { rows: rows.map(toRemoteRow), hasMore: rows.length === limit };
  }

  async push(kind: string, document: SyncedDocument): Promise<PushOutcome> {
    try {
      const { rows } = await this.server.as(
        this.sub,
        `insert into public.documents (owner_id, kind, id, data, updated_at, deleted_at)
         values ($1, $2, $3, $4::jsonb, $5, $6)
         on conflict (owner_id, kind, id) do update set data = excluded.data,
           updated_at = excluded.updated_at, deleted_at = excluded.deleted_at
         returning synced_at`,
        [
          this.sub,
          kind,
          document.id,
          JSON.stringify(document),
          document.updatedAt,
          document.deletedAt ?? null,
        ],
      );
      return rows.length > 0 ? "applied" : "ignored";
    } catch (error) {
      const code = (error as { code?: string }).code;
      throw code === "23514"
        ? new RejectedDocumentError(`Document « ${document.id} » refusé`, { cause: error })
        : new RemoteError(`Envoi impossible`, { cause: error });
    }
  }

  async fetch(kind: string, id: string): Promise<RemoteRow | null> {
    const { rows } = await this.server.as<Row>(
      this.sub,
      `select id, data, ${SYNCED_AT} as synced_at from public.documents where kind = $1 and id = $2`,
      [kind, id],
    );
    return rows[0] ? toRemoteRow(rows[0]) : null;
  }
}
