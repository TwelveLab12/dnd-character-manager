import { compareUpdatedAt } from "@/domain/document-clock";
import type { Spell } from "@/domain/spell";
import { sameContent } from "./same-content";
import { spellSchema } from "./schemas/spell-schema";
import { parseImportEntries } from "./parse-import-entries";
import type { ImportRow } from "./preview-import";
import { previewImport } from "./preview-import";
import { slugify } from "./slugify";

export type SpellImportRow = ImportRow<Spell>;

/** Renseigne un id par défaut (slugify du nom) quand le JSON importé n'en fournit pas, avant
 * validation — laisse zod signaler l'erreur si `name` lui-même est absent/invalide plutôt que de
 * produire une erreur d'id dérivé qui masquerait la vraie cause. */
function fillDefaultSpellId(raw: unknown): unknown {
  if (typeof raw !== "object" || raw === null) {
    return raw;
  }
  const record = raw as Record<string, unknown>;
  if (typeof record.id === "string" && record.id.trim() !== "") {
    return raw;
  }
  if (typeof record.name !== "string" || record.name.trim() === "") {
    return raw;
  }
  return { ...record, id: slugify(record.name) };
}

/** Seulement entre deux dates connues : un fichier sans dates ne dit pas s'il est plus ancien. */
function isOlderSpell(incoming: Spell, current: Spell): boolean {
  return (
    incoming.updatedAt !== undefined &&
    current.updatedAt !== undefined &&
    compareUpdatedAt(incoming.updatedAt, current.updatedAt) < 0
  );
}

export function previewSpellImport(
  rawEntries: unknown[],
  existingSpells: Spell[],
): SpellImportRow[] {
  return previewImport(rawEntries, {
    schema: spellSchema,
    existing: existingSpells,
    fillDefaults: fillDefaultSpellId,
    isIdentical: sameContent,
    isOlder: isOlderSpell,
  });
}

export function parseSpellImportEntries(text: string) {
  return parseImportEntries(text, "spells");
}
