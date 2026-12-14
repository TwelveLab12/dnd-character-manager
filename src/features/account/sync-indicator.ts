import type { AccountState } from "@/lib/sync/account-sync";
import { CHARACTER_KIND, SPELL_KIND, type DocumentKind } from "@/lib/sync/kinds";
import type { SyncResult } from "@/lib/sync/sync";
import type { SyncState } from "@/lib/sync/sync-controller";

/** Les documents d'une sorte que la dernière passe a écartés. */
export interface SkippedDocuments {
  kind: DocumentKind;
  /** Illisibles par cette version de l'application : ils restent sur le compte. */
  invalid: number;
  /** Refusés par le serveur : ils restent sur l'appareil. */
  rejected: number;
}

/** Ce que l'interface montre de la synchronisation d'un compte (#244). */
export type SyncIndicator =
  | { status: "consent" }
  | { status: "syncing" }
  | { status: "offline" }
  | { status: "error"; message: string; retrying: boolean }
  | { status: "skipped"; documents: SkippedDocuments[] }
  | { status: "synced" };

export type SyncIndicatorStatus = SyncIndicator["status"];

/** Lus après « Compte » par un lecteur d'écran, comme « (non lues) » sur « Nouveautés ». */
export const INDICATOR_LABELS: Record<SyncIndicatorStatus, string> = {
  consent: "accord attendu",
  syncing: "synchronisation en cours",
  offline: "hors ligne",
  error: "erreur de synchronisation",
  skipped: "éléments écartés",
  synced: "synchronisé",
};

/** Les personnages passent d'abord : quand ils ne se lisent pas, les sorts attendent aussi. */
const UNREADABLE_MESSAGES: Record<DocumentKind, string> = {
  [CHARACTER_KIND]:
    "les personnages de cet appareil ne se lisent pas. Rien n'est envoyé ni reçu, pour ne pas les écraser.",
  [SPELL_KIND]:
    "les sorts de cet appareil ne se lisent pas. Ils ne sont ni envoyés ni reçus, pour ne pas les écraser. La synchronisation de vos personnages, elle, continue.",
};

function unreadableKind(error: Error): DocumentKind {
  return "kind" in error && error.kind === SPELL_KIND ? SPELL_KIND : CHARACTER_KIND;
}

/**
 * Le message d'une passe en échec. Les classes d'erreur du moteur sont reconnues à leur nom, pour ne
 * pas charger le moteur avec l'interface.
 */
export function syncErrorMessage(error: unknown): { message: string; retrying: boolean } {
  if (error instanceof Error && error.name === "LocalStorageUnreadableError") {
    return { message: UNREADABLE_MESSAGES[unreadableKind(error)], retrying: false };
  }
  return { message: "le serveur ne répond pas.", retrying: true };
}

function skippedDocuments(result: SyncResult | null): SkippedDocuments[] {
  const kinds: DocumentKind[] = [CHARACTER_KIND, SPELL_KIND];
  return kinds.flatMap((kind) => {
    const { invalid = 0, rejected = 0 } = result?.byKind[kind] ?? {};
    return invalid + rejected > 0 ? [{ kind, invalid, rejected }] : [];
  });
}

/** L'état d'une synchronisation en marche. */
export function indicatorOfSync(sync: SyncState<SyncResult>): SyncIndicator {
  switch (sync.status) {
    case "syncing":
      return { status: "syncing" };
    case "offline":
      return { status: "offline" };
    case "error":
      return { status: "error", ...syncErrorMessage(sync.error) };
    case "idle": {
      // Avant la première passe, qui part tout de suite (startSync) : rien n'est encore à jour.
      if (!sync.lastSyncedAt) return { status: "syncing" };
      const documents = skippedDocuments(sync.lastResult);
      return documents.length > 0 ? { status: "skipped", documents } : { status: "synced" };
    }
  }
}

/** L'état d'un compte, ou `null` quand il n'y a rien à montrer (pas de compte, pas connecté). */
export function syncIndicator(state: AccountState): SyncIndicator | null {
  switch (state.status) {
    case "consent":
      return { status: "consent" };
    case "signed-in":
      return indicatorOfSync(state.sync);
    default:
      return null;
  }
}

export interface Announcement {
  text: string;
  /** Un échec passe par `role="alert"`, le reste par `role="status"`. */
  urgent: boolean;
  /** Change à chaque annonce, pour qu'un même texte soit relu. */
  count: number;
}

export interface AnnouncerState {
  status: SyncIndicatorStatus | null;
  /** Dernier état stable : une passe en cours ne compte pas, pour qu'une coupure puis une passe
   * réussie s'annoncent bien comme un rétablissement. */
  settled: SyncIndicatorStatus | null;
  announcement: Announcement | null;
}

export const INITIAL_ANNOUNCER: AnnouncerState = {
  status: null,
  settled: null,
  announcement: null,
};

export interface AnnouncerOptions {
  /** Sur la page Compte, le détail est déjà là : l'annonce ne renvoie pas vers elle. */
  onAccountPage?: boolean;
}

/**
 * L'annonce d'un passage à `next` depuis le dernier état stable, ou `null` s'il n'y a rien à dire.
 * `SyncDetails` s'en sert aussi, pour ne pas doubler une annonce générale.
 */
export function announcementText(
  settled: SyncIndicatorStatus | null,
  next: SyncIndicatorStatus,
  { onAccountPage = false }: AnnouncerOptions = {},
): Omit<Announcement, "count"> | null {
  if (next === settled) return null;
  const details = onAccountPage ? "" : " Le détail est sur la page Compte.";
  switch (next) {
    case "error":
      return { text: `La synchronisation a échoué.${details}`, urgent: true };
    case "offline":
      return {
        text: "Hors ligne : vos modifications restent sur cet appareil et partiront au retour du réseau.",
        urgent: false,
      };
    case "skipped":
      return {
        text: `Synchronisation faite, sauf pour certains éléments.${details}`,
        urgent: false,
      };
    case "consent":
      // Sur la page Compte, le focus va déjà au titre de la question.
      return onAccountPage
        ? null
        : { text: `Synchronisation en attente de votre accord.${details}`, urgent: false };
    case "synced":
      // Le premier envoi peut durer (une bibliothèque de sorts) : on peut fermer l'application.
      if (settled === "consent") {
        return {
          text: "Vos personnages et vos sorts sont synchronisés avec ce compte.",
          urgent: false,
        };
      }
      return settled === "error" || settled === "offline"
        ? { text: "Synchronisation rétablie.", urgent: false }
        : null;
    default:
      return null;
  }
}

/**
 * Ce qui s'annonce aux lecteurs d'écran, sur toutes les pages (WCAG 4.1.3) : un échec, une coupure,
 * des documents écartés, un rétablissement, l'attente de l'accord et la fin de l'envoi qui le suit.
 * Ni chaque passe, ni la connexion. Une annonce devenue fausse est retirée de sa région, où on
 * pourrait encore la lire.
 */
export function advanceAnnouncer(
  previous: AnnouncerState,
  status: SyncIndicatorStatus | null,
  options: AnnouncerOptions = {},
): AnnouncerState {
  const silent = previous.announcement && { ...previous.announcement, text: "" };
  // Déconnecté : on repart de zéro, la prochaine connexion n'est pas un rétablissement.
  if (status === null) return { status, settled: null, announcement: silent };
  if (status === "syncing") {
    const answered = previous.status === "consent";
    return { ...previous, status, announcement: answered ? silent : previous.announcement };
  }
  const next = announcementText(previous.settled, status, options);
  return {
    status,
    settled: status,
    announcement: next
      ? { ...next, count: (previous.announcement?.count ?? 0) + 1 }
      : status === previous.settled
        ? previous.announcement
        : silent,
  };
}
