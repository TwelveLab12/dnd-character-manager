import type { LocalDocuments, SyncedDocument } from "./documents";
import type { DocumentKind } from "./kinds";
import {
  RejectedDocumentError,
  RemoteError,
  serverTimeKey,
  type PullCursor,
  type RemoteDocumentStore,
  type RemoteRow,
} from "./remote";
import type { SyncCursor, SyncStateStore } from "./sync-state";

/** Taille d'une page de lecture. */
export const PULL_PAGE_SIZE = 200;

/**
 * La lecture reprend un peu avant le curseur (docs/adr/0075). L'horloge d'une écriture est celle
 * du début de sa transaction, pas de sa validation : une écriture lente peut apparaître après une
 * plus récente. Relire quelques secondes est sans effet (un document déjà à jour est ignoré) et
 * évite d'en manquer. Une fois la position stabilisée, plus rien ne peut apparaître avant elle : la
 * lecture reprend juste après (`advanceCursor`).
 */
export const PULL_OVERLAP_MS = 5_000;

/** Une sorte de document synchronisée (docs/adr/0076) : comment la valider, où elle vit sur l'appareil. */
export interface SyncKind<T extends SyncedDocument> {
  /** La colonne `kind` de la table `documents`. */
  kind: DocumentKind;
  /** Valide un document reçu comme un fichier importé ; `null` s'il ne passe pas. */
  parse(data: unknown): T | null;
  local: LocalDocuments<T>;
}

/** Ce qu'une passe a fait pour une sorte de document. */
export interface KindResult {
  /** Documents lus sur le serveur (même ceux déjà à jour : la lecture se recoupe). */
  pulled: number;
  /** Versions reçues qui ont changé le contenu de l'appareil. */
  applied: number;
  /** Documents envoyés et appliqués par le serveur. */
  pushed: number;
  /** Documents du serveur que cette version de l'application ne sait pas lire, écartés. */
  invalid: number;
  /**
   * Documents de l'appareil que le serveur refuse, écartés : refusés pendant cette passe ou avant,
   * tant que leur version n'a pas changé (l'interface les signale jusque-là).
   */
  rejected: number;
}

/** Une passe : le total, et le détail par sorte pour l'interface (« 2 sorts écartés »). */
export interface SyncResult extends KindResult {
  byKind: Readonly<Record<string, KindResult>>;
}

export interface SyncDeps {
  userId: string;
  remote: RemoteDocumentStore;
  state: SyncStateStore;
  kinds: readonly SyncKind<SyncedDocument>[];
  /**
   * Une version reçue a changé le contenu de l'appareil pour cette sorte : l'interface se recharge
   * (docs/adr/0075, règle b). Appelé une fois par sorte et par passe, même si la passe échoue
   * ensuite.
   */
  onRemoteChange?: (kind: string) => void;
  /** L'horloge de l'appareil, réglable dans les tests. */
  now?: () => Date;
}

/** Le stockage local ne se lit pas : la synchronisation n'écrit rien par-dessus. */
export class LocalStorageUnreadableError extends Error {
  /** La sorte qui ne se lit pas : l'interface la nomme. */
  readonly kind: string;

  constructor(kind: string) {
    super(
      `Les données de l'appareil (« ${kind} ») sont illisibles : la synchronisation ne les touche pas.`,
    );
    this.name = "LocalStorageUnreadableError";
    this.kind = kind;
  }
}

const emptyResult = (): KindResult => ({
  pulled: 0,
  applied: 0,
  pushed: 0,
  invalid: 0,
  rejected: 0,
});

/**
 * La position à garder après une lecture. Une position nouvelle n'est pas stabilisée : une écriture
 * plus ancienne peut encore apparaître derrière elle. Elle l'est quand une lecture commencée au moins
 * `PULL_OVERLAP_MS` après l'avoir atteinte a relu le recouvrement sans rien trouver de plus récent :
 * toute écriture d'avant cette position a eu ce temps pour apparaître. Sans cela, un envoi groupé
 * (une bibliothèque de sorts) serait relu à chaque passe, sans fin (docs/adr/0079).
 *
 * Seul le temps écoulé sur l'appareil compte, pas l'heure qu'il affiche : une horloge fausse ne
 * change rien.
 */
function advanceCursor(
  stored: SyncCursor | null,
  reached: PullCursor | null,
  { startedAt, endedAt }: { startedAt: Date; endedAt: Date },
): SyncCursor | null {
  if (reached && (!stored || isAfter(reached, stored))) {
    return { ...reached, reachedAt: endedAt.toISOString() };
  }
  if (!stored || stored.settled) return stored;
  const { syncedAt, id, reachedAt } = stored;
  // Position gardée par une version précédente de l'application : on compte à partir de maintenant.
  if (reachedAt === undefined) return { syncedAt, id, reachedAt: endedAt.toISOString() };
  return startedAt.getTime() - Date.parse(reachedAt) >= PULL_OVERLAP_MS
    ? { syncedAt, id, settled: true }
    : stored;
}

/**
 * `a` vient-elle après `b` dans l'ordre du serveur (horloge, identifiant) ? À horloge égale, un autre
 * identifiant suffit : le serveur a rendu les lignes dans son ordre, qu'on ne rejoue pas ici.
 */
function isAfter(a: PullCursor, b: PullCursor): boolean {
  const order = serverTimeKey(a.syncedAt) - serverTimeKey(b.syncedAt);
  return order > 0 || (order === 0 && a.id !== b.id);
}

/**
 * Une passe de synchronisation (docs/adr/0075 et 0078), sorte par sorte : lire d'abord ce que le
 * serveur a de nouveau, puis envoyer ce qui est en retard. Lire d'abord laisse « la plus récente
 * gagne » trancher avec les dernières versions du serveur. Idempotente : relancer ne change rien.
 * Les erreurs remontent telles quelles, et ce qui a déjà été fait reste fait.
 */
export async function syncOnce(deps: SyncDeps): Promise<SyncResult> {
  const total = emptyResult();
  const byKind: Record<string, KindResult> = {};
  for (const kind of deps.kinds) {
    const result = await syncKind(kind, deps);
    byKind[kind.kind] = result;
    for (const key of Object.keys(total) as (keyof KindResult)[]) total[key] += result[key];
  }
  return { ...total, byKind };
}

async function syncKind<T extends SyncedDocument>(
  { kind, parse, local }: SyncKind<T>,
  { userId, remote, state, onRemoteChange, now = () => new Date() }: SyncDeps,
): Promise<KindResult> {
  const result = emptyResult();
  const invalidIds = new Set<string>();
  let changed = false;

  const readLocal = async () => {
    const { documents, readable } = await local.inspectAll();
    if (!readable) throw new LocalStorageUnreadableError(kind);
    return documents;
  };

  /** Valide un document reçu ; un document qui ne passe pas est noté illisible, jamais écrit. */
  const accept = async (row: RemoteRow): Promise<T | null> => {
    const document = parse(row.data);
    if (!document || document.id !== row.id) {
      invalidIds.add(row.id);
      await state.setUnreadable(userId, kind, row.id, true);
      return null;
    }
    return document;
  };

  /** Règle b : la version reçue est écrite telle quelle si elle gagne, puis notée connue du serveur. */
  const receive = async (document: T) => {
    if (await local.applyRemote(document)) {
      changed = true;
      result.applied += 1;
    }
    await state.markSynced(userId, kind, document.id, document.updatedAt);
  };

  try {
    await readLocal();

    // --- Documents illisibles lors d'une passe précédente : l'application a pu être mise à jour.
    for (const id of await state.unreadable(userId, kind)) {
      const row = await remote.fetch(kind, id);
      const document = row ? await accept(row) : null;
      if (!row || document) await state.setUnreadable(userId, kind, id, false);
      if (document) await receive(document);
    }

    // --- Lecture ---
    const startedAt = now();
    const stored = await state.getCursor(userId, kind);
    let reached: PullCursor | null = null;
    let after: PullCursor | null = stored;
    if (stored && !stored.settled) {
      after = {
        syncedAt: new Date(Date.parse(stored.syncedAt) - PULL_OVERLAP_MS).toISOString(),
        id: "",
      };
    }
    for (;;) {
      const page = await remote.pull(kind, after, PULL_PAGE_SIZE);
      for (const row of page.rows) {
        result.pulled += 1;
        const document = await accept(row);
        if (document) {
          // Lisible à nouveau (l'application a été mise à jour, ou le document corrigé).
          if (invalidIds.delete(row.id)) await state.setUnreadable(userId, kind, row.id, false);
          await receive(document);
        }
      }
      const last = page.rows.at(-1);
      // Le serveur rend les lignes dans son ordre : la dernière est la position la plus avancée.
      if (last) after = reached = { syncedAt: last.syncedAt, id: last.id };
      if (!page.hasMore || !last) break;
    }
    const cursor = advanceCursor(stored, reached, { startedAt, endedAt: now() });
    if (cursor && cursor !== stored) await state.setCursor(userId, kind, cursor);

    // --- Envoi ---
    const known = await state.knownRemote(userId, kind);
    const rejected = await state.rejectedVersions(userId, kind);
    for (const document of await readLocal()) {
      if (known.get(document.id) === document.updatedAt) continue;
      if (rejected.get(document.id) === document.updatedAt) {
        // Pas renvoyé à chaque passe, mais toujours compté : il n'est toujours pas sur le compte.
        result.rejected += 1;
        continue;
      }
      let outcome;
      try {
        outcome = await remote.push(kind, document);
      } catch (error) {
        if (!(error instanceof RejectedDocumentError)) throw error;
        await state.markRejected(userId, kind, document.id, document.updatedAt);
        result.rejected += 1;
        continue;
      }
      if (outcome === "applied") {
        await state.markSynced(userId, kind, document.id, document.updatedAt);
        result.pushed += 1;
        continue;
      }
      // Ignoré : le serveur a une version plus récente, ou de même date. Le curseur l'a peut-être
      // déjà dépassée : on la relit pour converger (docs/adr/0078).
      const row = await remote.fetch(kind, document.id);
      if (!row)
        throw new RemoteError(`Document « ${document.id} » introuvable après un envoi ignoré.`);
      const current = await accept(row);
      if (current) await receive(current);
      // Illisible ici : on garde la version du serveur, sans la renvoyer à chaque passe.
      else await state.markSynced(userId, kind, document.id, document.updatedAt);
    }
  } finally {
    if (changed) onRemoteChange?.(kind);
  }
  result.invalid = invalidIds.size;
  return result;
}
