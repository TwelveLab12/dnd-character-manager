import type { LocalDocuments, SyncedDocument } from "./documents";

/**
 * L'accord du joueur avant le premier envoi d'un appareil vers un compte (docs/adr/0075, #242).
 * Gardé sur l'appareil, par compte : se reconnecter au même compte ne redemande rien.
 */
export interface ConsentStore {
  hasConsent(userId: string): Promise<boolean>;
  grantConsent(userId: string): Promise<void>;
  /** Un autre compte a déjà reçu l'accord sur cet appareil : ses fiches peuvent y être restées. */
  consentedByOtherAccount(userId: string): Promise<boolean>;
}

export type ConsentCheck =
  | { status: "granted" }
  | {
      status: "needed";
      /** Fiches de l'appareil que le premier envoi emporterait, supprimées non comptées. */
      localCount: number;
      /** L'appareil a déjà servi avec un autre compte : ses fiches s'ajouteraient à celui-ci. */
      otherAccount: boolean;
    };

/**
 * Faut-il demander avant d'envoyer ? Jamais pour un appareil vide, ni pour un compte qui a déjà
 * répondu. Une fiche supprimée compte : sa suppression partirait aussi. Un stockage illisible
 * aussi, puisqu'on ne sait pas ce qu'il contient.
 */
export async function checkConsent(
  consent: ConsentStore,
  local: LocalDocuments<SyncedDocument>,
  userId: string,
): Promise<ConsentCheck> {
  if (await consent.hasConsent(userId)) return { status: "granted" };
  const { documents, readable } = await local.inspectAll();
  if (readable && documents.length === 0) {
    await consent.grantConsent(userId);
    return { status: "granted" };
  }
  return {
    status: "needed",
    localCount: documents.filter((document) => document.deletedAt === undefined).length,
    otherAccount: await consent.consentedByOtherAccount(userId),
  };
}
