import { z } from "zod";

/**
 * Miroir du type domaine `Spell` (src/domain/spell.ts), aligné sur les champs standards
 * republiés par les API ouvertes du SRD (ex : open5e) — voir
 * docs/adr/0004-json-import-export-open5e-schema.md. `id` est requis ici : l'appelant (voir
 * importer.ts) le renseigne par défaut à partir du nom (slugify) avant validation si absent du
 * JSON importé.
 *
 * Les objets sont des `looseObject`, comme ceux d'un personnage : un champ inconnu est gardé, pas
 * retiré (docs/adr/0075, règle c). Ce schéma sert à l'import comme à la réception d'un sort
 * synchronisé, où une version plus ancienne de l'application ne doit rien amputer.
 */
export const spellComponentsSchema = z.looseObject({
  verbal: z.boolean(),
  somatic: z.boolean(),
  material: z.boolean(),
  materialDescription: z.string().min(1).optional(),
});

export const spellSchema = z.looseObject({
  id: z.string().min(1),
  name: z.string().min(1),
  level: z.number().int().min(0).max(9),
  school: z.string().min(1),
  castingTime: z.string().min(1),
  range: z.string().min(1),
  components: spellComponentsSchema,
  duration: z.string().min(1),
  concentration: z.boolean().default(false),
  ritual: z.boolean().default(false),
  description: z.string().min(1),
  higherLevel: z.string().min(1).optional(),
  classes: z.array(z.string()).default([]),
  source: z.string().min(1).optional(),
  // Absente d'un fichier écrit à la main ou converti d'open5e : la date reste alors inconnue
  // (docs/adr/0079), au lieu de valoir l'instant de l'import.
  updatedAt: z.string().min(1).optional(),
  // Suppression logique (docs/adr/0075, règle a) : présente dans un sort reçu du serveur.
  deletedAt: z.string().min(1).optional(),
});
