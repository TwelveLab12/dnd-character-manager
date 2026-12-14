import type { LocalDocuments, SyncedDocument } from "./documents";
import type { DocumentKind } from "./kinds";

/**
 * L'accord du joueur avant le premier envoi d'un appareil vers un compte (docs/adr/0075, #242).
 * Gardé sur l'appareil, par compte : se reconnecter au même compte ne redemande rien. Il vaut pour
 * les sortes que l'application synchronisait alors, pas pour celles ajoutées depuis
 * (docs/adr/0079).
 */
export interface ConsentStore {
  /** Les sortes que l'accord couvre ; vide quand ce compte n'a jamais répondu sur cet appareil. */
  consentedKinds(userId: string): Promise<ReadonlySet<string>>;
  /** Retient l'accord pour ces sortes, en plus de celles déjà couvertes. */
  grantConsent(userId: string, kinds: readonly DocumentKind[]): Promise<void>;
  /** Un autre compte a déjà reçu l'accord sur cet appareil : ses documents peuvent y être restés. */
  consentedByOtherAccount(userId: string): Promise<boolean>;
}

/** Les documents de l'appareil qu'un envoi emporterait, par sorte. */
export type LocalCounts = Partial<Record<DocumentKind, number>>;

export interface ConsentRequest {
  /**
   * Par sorte en attente d'accord et présente sur l'appareil, le nombre de documents visibles : 0
   * quand il ne reste que des suppressions.
   */
  localCounts: LocalCounts;
  /**
   * Par sorte en attente d'accord, le nombre de suppressions qui partiraient aussi ; une sorte sans
   * suppression n'y est pas. C'est un maximum : le serveur ignore celles d'un document modifié depuis,
   * et le compte n'a peut-être jamais eu les autres.
   */
  deletedCounts: LocalCounts;
  /** Les sortes en attente d'accord dont le stockage ne se lit pas : elles ne partiraient pas. */
  unreadable: readonly DocumentKind[];
  /** Ce compte synchronise déjà d'autres sortes sur cet appareil : la question les complète. */
  alreadySyncing: boolean;
  /** L'appareil a déjà servi avec un autre compte : son contenu s'ajouterait à celui-ci. */
  otherAccount: boolean;
}

export type ConsentCheck = { status: "granted" } | ({ status: "needed" } & ConsentRequest);

/**
 * Faut-il demander avant d'envoyer ? Jamais pour une sorte absente de l'appareil, ni pour une sorte
 * que l'accord couvre déjà. Un document supprimé compte : sa suppression partirait aussi. Un stockage
 * illisible aussi, puisqu'on ne sait pas ce qu'il contient.
 */
export async function checkConsent(
  consent: ConsentStore,
  kinds: readonly { kind: DocumentKind; local: LocalDocuments<SyncedDocument> }[],
  userId: string,
): Promise<ConsentCheck> {
  const consented = await consent.consentedKinds(userId);
  const missing = kinds.filter(({ kind }) => !consented.has(kind));
  if (missing.length === 0) return { status: "granted" };

  const localCounts: LocalCounts = {};
  const deletedCounts: LocalCounts = {};
  const unreadable: DocumentKind[] = [];
  for (const { kind, local } of missing) {
    const { documents, readable } = await local.inspectAll();
    if (!readable) unreadable.push(kind);
    else if (documents.length > 0) {
      const visible = documents.filter((document) => document.deletedAt === undefined).length;
      localCounts[kind] = visible;
      if (visible < documents.length) deletedCounts[kind] = documents.length - visible;
    }
  }
  if (Object.keys(localCounts).length + unreadable.length === 0) {
    await consent.grantConsent(
      userId,
      missing.map(({ kind }) => kind),
    );
    return { status: "granted" };
  }
  return {
    status: "needed",
    localCounts,
    deletedCounts,
    unreadable,
    alreadySyncing: consented.size > 0,
    otherAccount: await consent.consentedByOtherAccount(userId),
  };
}
