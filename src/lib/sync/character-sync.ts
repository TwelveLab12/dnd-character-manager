import type { Character } from "@/domain/character";
import { characterSchema } from "@/import-export/schemas/character-schema";
import type { LocalDocuments } from "./documents";
import { CHARACTER_KIND } from "./kinds";
import type { SyncKind } from "./sync";

/** La sorte des personnages dans la table `documents` (docs/adr/0076). */
export { CHARACTER_KIND };

/**
 * Valide une fiche reçue du serveur comme une fiche importée (docs/adr/0076, point 1) : même
 * schéma, même normalisation d'un format antérieur, champs inconnus gardés (docs/adr/0075, règle c).
 */
export function parseCharacterDocument(data: unknown): Character | null {
  const result = characterSchema.safeParse(data);
  return result.success ? (result.data as Character) : null;
}

/** Les personnages de l'appareil, comme sorte synchronisée. */
export function characterSyncKind(local: LocalDocuments<Character>): SyncKind<Character> {
  return { kind: CHARACTER_KIND, parse: parseCharacterDocument, local };
}
