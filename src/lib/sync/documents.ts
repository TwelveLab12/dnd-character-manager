import { compareUpdatedAt } from "@/domain/document-clock";
import { deepEqual } from "@/import-export/deep-equal";

/**
 * Ce que la synchronisation demande à un document (docs/adr/0075 et 0076) : un identifiant, la date
 * de sa dernière modification, et sa suppression logique. `Character` y répond. Un `Spell` peut ne
 * pas avoir de date : son repository lui en donne une à la lecture (docs/adr/0079).
 */
export interface SyncedDocument {
  id: string;
  updatedAt: string;
  deletedAt?: string;
}

/**
 * Une version reçue du serveur remplace-t-elle la version locale ? (docs/adr/0075, règles b et c)
 * Oui si l'appareil n'en a pas, si elle est plus récente, ou si elle a la même date et un contenu
 * différent : le serveur fait alors foi, ce qui répare une copie abîmée par une version plus
 * ancienne de l'application.
 */
export function remoteVersionWins<T extends SyncedDocument>(
  local: T | undefined,
  remote: T,
): boolean {
  if (!local) return true;
  const order = compareUpdatedAt(remote.updatedAt, local.updatedAt);
  return order > 0 || (order === 0 && !deepEqual(local, remote));
}

/**
 * Les documents d'une sorte sur l'appareil, vus par le moteur (docs/adr/0078). Plus étroit qu'un
 * repository : le moteur ne lit pas document par document, il compare tout ce que l'appareil a.
 * Si le stockage local change un jour, seule cette implémentation est à réécrire.
 */
export interface LocalDocuments<T extends SyncedDocument> {
  /**
   * Tous les documents, suppressions comprises. `readable: false` quand le stockage existe mais ne
   * se lit pas (corrompu, ou d'une version plus récente de l'application) : le moteur ne fait alors
   * rien, pour ne jamais écrire par-dessus.
   */
  inspectAll(): Promise<{ documents: T[]; readable: boolean }>;
  /**
   * Écrit une version reçue telle quelle, `updatedAt` compris, si elle gagne
   * (`remoteVersionWins`). La décision et l'écriture se font d'un bloc, sans laisser passer une
   * modification locale entre les deux. Renvoie vrai si le contenu local a changé.
   */
  applyRemote(document: T): Promise<boolean>;
}
