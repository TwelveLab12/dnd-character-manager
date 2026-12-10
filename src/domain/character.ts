import type { AbilityName, AbilityScores } from "./ability-scores";
import type { ArmorClassEffect } from "./armor-class-effect";
import type { ClassResourceId } from "./character-class";
import type { CharacterFeature } from "./feature";
import type { Currency } from "./currency";
import type { ArmorCategory, InventoryItem, WeaponCategory } from "./inventory";
import type { JournalSession } from "./journal";
import type { RaceSelection } from "./race";
import type { CharacterSpellTag } from "./spell-tag";
import type { ActiveWildShape, BeastForm } from "./wild-shape";

/** PV consommés en partie. Le maximum n'est pas stocké : il est calculé (docs/adr/0027). */
export interface HitPoints {
  current: number;
  temporary: number;
}

/**
 * Méthode de gain de PV à chaque niveau après le 1er (règles 2014) : valeur fixe (moitié du dé de
 * vie + 1) ou dés lancés (résultats saisis dans `hitPointRolls`).
 */
export type HitPointMethod = "fixed" | "rolled";

/** Emplacements d'un niveau de sort, tels que CALCULÉS (voir computeSpellSlots) : le total découle
 * de la classe et du niveau, seul `used` provient de l'état stocké (`Character.spellSlotsUsed`). */
export interface SpellSlotLevel {
  level: number;
  total: number;
  used: number;
}

/** Emplacements utilisés par niveau de sort (clé = niveau 1-9, en texte comme en JSON). Les totaux ne sont jamais
 * stockés : ils sont calculés depuis la classe et le niveau — voir docs/adr/0022. */
export type SpellSlotsUsed = Partial<Record<string, number>>;

/** Utilisations dépensées par ressource de classe (ex : `{ "channel-divinity": 1 }`). */
export type ClassResourcesUsed = Partial<Record<ClassResourceId, number>>;

export interface SpellcastingInfo {
  /** Caractéristique d'incantation, seulement pour une classe absente du registre
   * (src/domain/character-class.ts) : pour une classe connue, elle est déduite de la classe. */
  ability?: AbilityName;
  /** La feuille source fige parfois une valeur qui diverge du calcul théorique. */
  spellSaveDCOverride?: number;
  spellAttackBonusOverride?: number;
  /** Remplace le nombre maximum de sorts préparés calculé (don, règle maison…). */
  preparedSpellsMaxOverride?: number;
}

/** Jets de sauvegarde contre la mort en cours, à 0 PV (docs/adr/0060). */
export interface DeathSaves {
  successes: number;
  failures: number;
}

export interface Concentration {
  active: boolean;
  spellId?: string;
}

export interface Character {
  id: string;
  name: string;
  /** Libellé libre affiché (« Clerc », « Cleric »…). */
  class: string;
  /** Classe connue des règles (src/domain/character-class.ts) : c'est elle qui détermine les
   * valeurs calculées (emplacements, ressources de classe, caractéristique d'incantation).
   * Indépendante du libellé `class`, comme `raceSelection` l'est de `race`. */
  classId?: string;
  subclass?: string;
  /** Sous-classe connue des règles (ex : Domaine du Crépuscule), au sein de `classId` : elle
   * détermine sorts toujours préparés, maîtrises et options de ressources — voir
   * src/domain/subclass.ts. Indépendante du libellé libre `subclass`. */
  subclassId?: string;
  level: number;
  race?: string;
  /** Choix structuré (race + caractéristiques sélectionnées pour un bonus au choix) utilisé pour
   * calculer les scores effectifs — voir src/domain/calculations/effective-ability-scores.ts.
   * Indépendant du champ `race` ci-dessus (texte libre, purement descriptif) : les deux peuvent
   * diverger sans conséquence, ex. `race: "Humain variant (Illuskien)"` avec
   * `raceSelection.raceId: "humain-variant"`. */
  raceSelection?: RaceSelection;
  background?: string;
  hitPoints: HitPoints;
  /** Absent = valeur fixe. */
  hitPointMethod?: HitPointMethod;
  /** Résultats du dé de vie aux niveaux 2, 3… (index 0 = niveau 2), en mode « dés lancés ». La
   * Constitution s'y ajoute automatiquement. */
  hitPointRolls?: number[];
  /** Niveau d'épuisement de 0 à 6 (docs/adr/0066) ; absent = 0. */
  exhaustion?: number;
  /** Jets contre la mort à 0 PV ; absent = aucun. Remis à zéro dès que les PV remontent. */
  deathSaves?: DeathSaves;
  /** Stabilisé à 0 PV : plus de jets contre la mort (docs/adr/0060). */
  stable?: boolean;
  /** Dés de vie dépensés (docs/adr/0059) ; absent = aucun. La réserve (un dé par niveau) est
   * calculée — voir src/domain/calculations/hit-dice.ts. */
  hitDiceUsed?: number;
  /** PV max saisis, uniquement pour une classe hors registre (sans dé de vie connu). */
  baseMaxHitPoints?: number;
  /** Dons connus des règles (src/domain/feat.ts), dont les effets modélisés sont appliqués
   * automatiquement (ex : Robuste → PV max). */
  featIds?: string[];
  /** Pas de champ de CA stocké : elle est toujours calculée — voir
   * src/domain/calculations/armor-class.ts. Maîtrises d'armure : n'influent pas sur la CA (règles
   * 2014), seulement sur les avertissements affichés. */
  armorProficiencies?: ArmorCategory[];
  /** Maîtrises d'armure accordées par la classe ou la sous-classe que le joueur a retirées pour ce
   * personnage (docs/adr/0035) : les règles restent la valeur par défaut, ceci l'exception. */
  removedArmorProficiencies?: ArmorCategory[];
  /** Don « Maître des armures intermédiaires » : plafond de Dextérité +3 au lieu de +2. */
  mediumArmorMaster?: boolean;
  armorClassEffects?: ArmorClassEffect[];
  /** Bonus d'initiative en plus du modificateur de Dextérité (ex : don Vigilant +5). L'initiative
   * elle-même est calculée — voir src/domain/calculations/combat-stats.ts. */
  initiativeExtraBonus?: number;
  /** Bonus de vitesse en mètres, ajouté à la vitesse de la race (ex : Déplacement sans armure du
   * Moine, +3 m au niveau 2) — voir computeSpeed. */
  speedExtraBonus?: number;
  /** Vitesse de base en mètres, uniquement pour une race hors registre : pour une race connue, la
   * vitesse est calculée (docs/adr/0026). */
  baseSpeed?: number;
  /** Scores DE BASE (avant bonus racial) — voir effectiveAbilityScores pour les valeurs utilisées
   * dans les calculs (modificateurs, jets, compétences, DD/bonus de sort). */
  abilityScores: AbilityScores;
  /** Maîtrises de jets de sauvegarde EN PLUS de celles de la classe (ex : don Résilient) — les
   * maîtrises de classe sont calculées, voir effectiveSavingThrowProficiencies. */
  savingThrowProficiencies: AbilityName[];
  /** Jets de sauvegarde accordés par la classe que le joueur a retirés pour ce personnage
   * (docs/adr/0037), comme `removedArmorProficiencies`. */
  removedSavingThrowProficiencies?: AbilityName[];
  /** Options de ressource de classe accordées par les règles (ex : Renvoi des morts-vivants) que
   * le joueur a retirées pour ce personnage (docs/adr/0038), par id d'option. */
  removedClassResourceOptions?: string[];
  skillProficiencies: string[];
  concentration: Concentration;
  /** En rage (Barbare, docs/adr/0055) : bonus aux dégâts, résistances ; fin manuelle ou au
   * repos — voir src/domain/calculations/rage.ts. */
  raging?: boolean;
  /** Gourdin magique lancé sur cette arme (docs/adr/0068) : caractéristique d'incantation et d8
   * tant qu'elle reste en main — voir src/domain/calculations/shillelagh.ts. */
  shillelagh?: { itemId: string };
  /** Entité symbiotique active (Cercle des spores, docs/adr/0069) : prend fin avec ses PV
   * temporaires — voir src/domain/calculations/circle-of-spores.ts. */
  symbioticEntity?: boolean;
  /** Bêtes enregistrées pour la Forme sauvage (docs/adr/0070). */
  wildShapeForms?: BeastForm[];
  /** Forme sauvage en cours et PV de la bête ; absent = forme normale. */
  wildShape?: ActiveWildShape;
  /** Maîtrises d'armes par catégorie : le bonus de maîtrise ne s'ajoute au jet d'attaque que pour
   * une arme maîtrisée. Pas de bonus d'attaque stocké : il est calculé par arme équipée — voir
   * src/domain/calculations/weapon-attack.ts. */
  weaponProficiencies?: WeaponCategory[];
  /** Maîtrises d'armes accordées par les règles que le joueur a retirées, comme
   * `removedArmorProficiencies`. */
  removedWeaponProficiencies?: WeaponCategory[];
  /** Arts martiaux (Moine, règles 2014) — voir src/domain/calculations/weapon-attack.ts. */
  martialArts?: boolean;
  /** Don Ambidextre : toute arme de corps à corps à une main peut aller en main secondaire. */
  dualWielder?: boolean;
  /** Style de combat « Combat à deux armes » : mod de caractéristique aux dégâts en main
   * secondaire. */
  twoWeaponFightingStyle?: boolean;
  spellcasting?: SpellcastingInfo;
  spellSlotsUsed: SpellSlotsUsed;
  classResourcesUsed: ClassResourcesUsed;
  knownSpellIds: string[];
  preparedSpellIds: string[];
  /** Domaine/toujours-préparé par sort connu — voir src/domain/spell-tag.ts. */
  spellTags: CharacterSpellTag[];
  inventory: InventoryItem[];
  /** Bourse (pp, po, pe, pa, pc) ; absente = 0 pièce partout — voir src/domain/currency.ts et
   * docs/adr/0029. */
  currency?: Currency;
  features: CharacterFeature[];
  /** Palette visuelle du personnage — voir src/features/character-theme/theme-registry.ts. */
  themeId?: string;
  notes?: string;
  /** Journal de l'aventurier : notes de partie par session — voir src/domain/journal.ts. */
  journal?: JournalSession[];
  createdAt: string;
  /** Date de la dernière modification : départage deux versions d'une fiche (docs/adr/0075). Se
   * calcule par `nextUpdatedAt` (src/domain/document-clock.ts), jamais par l'heure seule. */
  updatedAt: string;
  /** Suppression logique (docs/adr/0075, règle a) : la fiche reste stockée pour que les autres
   * appareils apprennent sa suppression. Absent = non supprimée, sans migration. Les repositories
   * ne la montrent plus. */
  deletedAt?: string;
}
