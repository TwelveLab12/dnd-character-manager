import type { Spell } from "@/domain/spell";
import { spellSchema } from "@/import-export/schemas/spell-schema";
import type { LocalDocuments, SyncedDocument } from "./documents";
import { SPELL_KIND } from "./kinds";
import type { SyncKind } from "./sync";

/** Un sort vu par la synchronisation : toujours daté (docs/adr/0079). */
export type SyncedSpell = Spell & SyncedDocument;

/**
 * Valide un sort reçu du serveur comme un sort importé (docs/adr/0076, point 1), champs inconnus
 * gardés. Le serveur impose la date d'un document : un sort sans date n'en vient pas.
 */
export function parseSpellDocument(data: unknown): SyncedSpell | null {
  const result = spellSchema.safeParse(data);
  return result.success && result.data.updatedAt !== undefined
    ? (result.data as SyncedSpell)
    : null;
}

/** La bibliothèque de sorts de l'appareil, comme sorte synchronisée. */
export function spellSyncKind(local: LocalDocuments<SyncedSpell>): SyncKind<SyncedSpell> {
  return { kind: SPELL_KIND, parse: parseSpellDocument, local };
}
