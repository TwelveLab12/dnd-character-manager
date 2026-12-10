import { z } from "zod";
import type { Character } from "@/domain/character";
import type { Spell } from "@/domain/spell";
import { characterSchema } from "./character-schema";
import { spellSchema } from "./spell-schema";

/**
 * Export combiné "toutes les données" — permet un aller-retour complet entre environnements
 * (export navigateur A -> import navigateur B). `schemaVersion` permet de faire évoluer le format
 * sans casser un backup existant. Voir docs/adr/0004-json-import-export-open5e-schema.md.
 */
export const backupSchema = z.object({
  schemaVersion: z.literal(1),
  exportedAt: z.string(),
  characters: z.array(characterSchema),
  spells: z.array(spellSchema),
});

/**
 * Le format d'une sauvegarde, sur les types du domaine : le schéma des personnages garde les champs
 * inconnus (`looseObject`, docs/adr/0078), et son type déduit porte une signature d'index qu'une
 * interface comme `Character` ne remplit pas.
 */
export interface Backup extends Omit<z.infer<typeof backupSchema>, "characters" | "spells"> {
  characters: Character[];
  spells: Spell[];
}
