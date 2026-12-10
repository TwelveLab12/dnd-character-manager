import type { SyncedDocument } from "./documents";

/**
 * Position dans la lecture incrémentale d'une sorte : l'horloge du serveur **et** l'identifiant
 * (docs/adr/0075). L'horloge seule ne suffit pas : deux écritures de même horloge seraient
 * départagées au hasard, et une lecture par pages en sauterait une. `syncedAt` est gardé tel que
 * le serveur l'a donné : ses microsecondes comptent.
 */
export interface PullCursor {
  syncedAt: string;
  id: string;
}

/** Un document tel que le serveur le détient : pas encore validé. */
export interface RemoteRow {
  id: string;
  data: unknown;
  /** Horloge du serveur à l'écriture : sert de curseur, jamais comparée aux dates des appareils. */
  syncedAt: string;
}

export interface PullPage {
  /** Des plus anciennes aux plus récentes écritures du serveur. */
  rows: RemoteRow[];
  /** Il y a probablement une page suivante. */
  hasMore: boolean;
}

/** Ce que le serveur a fait d'un envoi : appliqué, ou ignoré parce qu'il a plus récent ou même date. */
export type PushOutcome = "applied" | "ignored";

/**
 * Le serveur vu par le moteur (docs/adr/0075, règle 4), pour un compte. Plus étroit qu'un
 * repository : lire ce qui a changé, envoyer un document, en relire un.
 */
export interface RemoteDocumentStore {
  /** Les écritures d'une sorte strictement après `after` dans l'ordre (horloge, identifiant) ; `null` : toutes. */
  pull(kind: string, after: PullCursor | null, limit: number): Promise<PullPage>;
  /**
   * Envoie un document. Le serveur n'applique que ce qui est plus récent que ce qu'il a : un envoi
   * ignoré n'est pas une erreur. Lève `RejectedDocumentError` si le serveur refuse ce document
   * (trop gros, mal formé), `RemoteError` pour tout le reste.
   */
  push(kind: string, document: SyncedDocument): Promise<PushOutcome>;
  /** Un document du compte, ou `null` s'il n'existe pas. */
  fetch(kind: string, id: string): Promise<RemoteRow | null>;
}

/** Échec passager d'une requête (réseau, session, base indisponible) : la passe sera reprise. */
export class RemoteError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "RemoteError";
  }
}

/**
 * Le serveur refuse ce document, dans cette version (plus de 1 Mo, contrainte non respectée) :
 * réessayer ne servirait à rien. Le moteur l'écarte sans bloquer les autres.
 */
export class RejectedDocumentError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "RejectedDocumentError";
  }
}

/**
 * Clé de tri d'une horloge du serveur, à la microseconde : `Date.parse` s'arrête à la milliseconde,
 * et Postgres retire les zéros de fin (« .1335 » pour « .133500 »).
 */
export function serverTimeKey(syncedAt: string): number {
  const fraction = /\.(\d+)/.exec(syncedAt)?.[1] ?? "";
  const micros = Number(fraction.padEnd(6, "0").slice(3, 6));
  return Date.parse(syncedAt) * 1000 + micros;
}
