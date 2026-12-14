import type { PullCursor } from "./remote";

/**
 * La position de lecture gardée par l'appareil. Tant qu'elle n'est pas stabilisée, la lecture
 * reprend un peu avant elle (`PULL_OVERLAP_MS`), au cas où une écriture lente apparaîtrait après une
 * plus récente.
 */
export interface SyncCursor extends PullCursor {
  /** Heure de l'appareil à la fin de la lecture qui a atteint cette position. */
  reachedAt?: string;
  /**
   * Le recouvrement a été relu assez longtemps après `reachedAt` : plus aucune écriture ne peut
   * apparaître avant cette position, la lecture reprend juste après (docs/adr/0079).
   */
  settled?: boolean;
}

/**
 * Ce que l'appareil sait du serveur, par compte et par sorte (docs/adr/0075, règle 4) : pas de file
 * d'écritures. Un document est à envoyer quand sa date locale diffère de celle que le serveur
 * détient d'après ce qu'on lui a envoyé ou reçu. Gardé à part des fiches.
 */
export interface SyncStateStore {
  getCursor(userId: string, kind: string): Promise<SyncCursor | null>;
  setCursor(userId: string, kind: string, cursor: SyncCursor): Promise<void>;
  /** Pour chaque document, la date de la version que le serveur détient. */
  knownRemote(userId: string, kind: string): Promise<Map<string, string>>;
  markSynced(userId: string, kind: string, id: string, updatedAt: string): Promise<void>;
  /** Les versions que le serveur a refusées : elles ne repartent pas tant qu'elles ne changent pas. */
  rejectedVersions(userId: string, kind: string): Promise<Map<string, string>>;
  markRejected(userId: string, kind: string, id: string, updatedAt: string): Promise<void>;
  /**
   * Les documents du serveur que cette version de l'application ne sait pas lire. Ils sont relus à
   * chaque passe : une fois l'application mise à jour, ils arrivent sans attendre leur prochaine
   * modification.
   */
  unreadable(userId: string, kind: string): Promise<Set<string>>;
  setUnreadable(userId: string, kind: string, id: string, unreadable: boolean): Promise<void>;
}
