import type { AppSupabaseClient } from "@/lib/supabase/client";
import type { TablesInsert } from "@/lib/supabase/database.types";
import type { SyncedDocument } from "./documents";
import {
  RejectedDocumentError,
  RemoteError,
  type PullCursor,
  type PullPage,
  type PushOutcome,
  type RemoteDocumentStore,
  type RemoteRow,
} from "./remote";

/** La partie du client que le serveur utilise : un faux client suffit aux tests. */
export type DocumentsClient = Pick<AppSupabaseClient, "from">;

interface PostgrestError {
  message: string;
  code?: string;
}

/**
 * Codes Postgres d'un document que le serveur refusera toujours, dans cette version : contrainte
 * non respectée (taille, sorte, colonnes qui contredisent le document), valeur absente ou mal
 * formée. Réessayer n'y changerait rien. Tout le reste (réseau, session, droits, base) se réessaie.
 */
const REJECTED_CODES = new Set(["23514", "23502", "22P02", "22007", "22008"]);

/** Une valeur de filtre PostgREST entre guillemets : virgules, parenthèses et « : » n'y comptent plus. */
const quoted = (value: string) => `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;

/**
 * La table `documents` (docs/adr/0076), vue par supabase-js sous l'identité du compte connecté. La
 * sécurité par ligne ne laisse voir que ses documents : aucun filtre `owner_id` à la lecture.
 */
export class SupabaseRemoteStore implements RemoteDocumentStore {
  private readonly client: DocumentsClient;
  private readonly userId: string;

  constructor(client: DocumentsClient, userId: string) {
    this.client = client;
    this.userId = userId;
  }

  async pull(kind: string, after: PullCursor | null, limit: number): Promise<PullPage> {
    let query = this.client
      .from("documents")
      .select("id, data, synced_at")
      .eq("kind", kind)
      .order("synced_at", { ascending: true })
      .order("id", { ascending: true })
      .limit(limit);
    // Strictement après (horloge, identifiant), sur l'index `documents_pull_idx`.
    if (after) {
      const at = quoted(after.syncedAt);
      query = query.or(`synced_at.gt.${at},and(synced_at.eq.${at},id.gt.${quoted(after.id)})`);
    }
    const { data, error } = await query;
    if (error)
      throw new RemoteError(`Lecture des documents impossible : ${error.message}`, {
        cause: error,
      });
    return {
      rows: data.map((row) => ({ id: row.id, data: row.data, syncedAt: row.synced_at })),
      hasMore: data.length === limit,
    };
  }

  async push(kind: string, document: SyncedDocument): Promise<PushOutcome> {
    // Le déclencheur du serveur ignore une écriture plus ancienne ou de même date, même dans un
    // upsert : la réponse ne contient alors aucune ligne (vérifié sur la base locale le 10/12/2026).
    const { data, error } = await this.client
      .from("documents")
      .upsert(
        {
          owner_id: this.userId,
          kind,
          id: document.id,
          data: document as unknown as TablesInsert<"documents">["data"],
          updated_at: document.updatedAt,
          deleted_at: document.deletedAt ?? null,
        },
        { onConflict: "owner_id,kind,id" },
      )
      .select("synced_at");
    if (error) throw toPushError(error, document.id);
    return data.length > 0 ? "applied" : "ignored";
  }

  async fetch(kind: string, id: string): Promise<RemoteRow | null> {
    const { data, error } = await this.client
      .from("documents")
      .select("id, data, synced_at")
      .eq("kind", kind)
      .eq("id", id)
      .maybeSingle();
    if (error)
      throw new RemoteError(`Lecture du document impossible : ${error.message}`, { cause: error });
    return data ? { id: data.id, data: data.data, syncedAt: data.synced_at } : null;
  }
}

function toPushError(error: PostgrestError, id: string): Error {
  const message = `Envoi du document « ${id} » impossible : ${error.message}`;
  return REJECTED_CODES.has(error.code ?? "")
    ? new RejectedDocumentError(message, { cause: error })
    : new RemoteError(message, { cause: error });
}
