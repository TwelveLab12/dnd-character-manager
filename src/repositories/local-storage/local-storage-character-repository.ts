import type { Character } from "@/domain/character";
import { nextUpdatedAt } from "@/domain/document-clock";
import { deepEqual } from "@/import-export/deep-equal";
import { remoteVersionWins, type LocalDocuments } from "@/lib/sync/documents";
import type { CharacterRepository, UpsertManyResult } from "../contracts/character-repository";
import { normalizeLegacyCharacter } from "@/domain/migrations/normalize-legacy-character";
import { LocalStorageClient } from "./local-storage-client";

/**
 * Versions du format des personnages :
 * - 1 : format d'origine ;
 * - 2 : valeurs dérivées calculées (classId, emplacements utilisés seulement, ressources de classe)
 *   — voir docs/adr/0022 et 0023 ;
 * - 3 : sous-classe connue (subclassId), déduite du libellé libre — voir docs/adr/0025 ;
 * - 4 : jets de sauvegarde de classe, vitesse et initiative calculés — voir docs/adr/0026 ;
 * - 5 : PV max calculés (dé de vie, valeur fixe ou dés lancés) — voir docs/adr/0027 ;
 * - 6 : dons connus (featIds), déduits des capacités — voir docs/adr/0028.
 *
 * La suppression logique (`deletedAt`, docs/adr/0075) ne change pas de version : son absence vaut
 * « non supprimée ».
 *
 * La normalisation étant idempotente, une seule fonction migre depuis n'importe quelle version.
 */
const CHARACTERS_SCHEMA_VERSION = 6;

function migrateCharacters(data: unknown): Character[] {
  return Array.isArray(data) ? (data.map(normalizeLegacyCharacter) as Character[]) : [];
}

const isLive = (character: Character) => character.deletedAt === undefined;

/** Retire la suppression logique : une fiche enregistrée ou importée est visible. */
function withoutDeletion(character: Character): Character {
  const { deletedAt: _deletedAt, ...rest } = character;
  return rest;
}

export class LocalStorageCharacterRepository
  implements CharacterRepository, LocalDocuments<Character>
{
  private readonly store: LocalStorageClient<Character[]>;
  private readonly now: () => Date;
  private readonly localWriteListeners = new Set<() => void>();

  /**
   * `storage` et `now` simulent un autre appareil dans les tests : son propre stockage, sa propre
   * horloge.
   */
  constructor({ storage, now = () => new Date() }: { storage?: Storage; now?: () => Date } = {}) {
    this.store = new LocalStorageClient<Character[]>("characters", [], {
      schemaVersion: CHARACTERS_SCHEMA_VERSION,
      migrate: migrateCharacters,
      storage,
    });
    this.now = now;
  }

  /** Date d'une modification locale : toujours après la version enregistrée (docs/adr/0078). */
  private stamp(previous: Character): string {
    return nextUpdatedAt(previous.updatedAt, this.now());
  }

  /**
   * Prévient après chaque écriture faite sur l'appareil (création, modification, import,
   * suppression) : la synchronisation sait alors qu'il y a quelque chose à envoyer. Une version
   * reçue du serveur (`applyRemote`) ne prévient pas : elle n'a rien à renvoyer.
   */
  onLocalWrite(listener: () => void): () => void {
    this.localWriteListeners.add(listener);
    return () => this.localWriteListeners.delete(listener);
  }

  private writeLocal(characters: Character[]): void {
    this.store.write(characters);
    for (const listener of this.localWriteListeners) listener();
  }

  async list(): Promise<Character[]> {
    return this.store.read().filter(isLive);
  }

  async getById(id: string): Promise<Character | null> {
    return this.store.read().find((character) => character.id === id && isLive(character)) ?? null;
  }

  async create(character: Character): Promise<Character> {
    const characters = this.store.read();
    // Une fiche supprimée garde son identifiant : on ne le réattribue pas.
    if (characters.some((existing) => existing.id === character.id)) {
      throw new Error(`Character with id "${character.id}" already exists`);
    }
    this.writeLocal([...characters, character]);
    return character;
  }

  async update(id: string, character: Character): Promise<Character> {
    const characters = this.store.read();
    const index = characters.findIndex((existing) => existing.id === id && isLive(existing));
    const existing = characters[index];
    if (!existing) {
      throw new Error(`Character with id "${id}" not found`);
    }
    // Toujours après la version enregistrée, même si l'horloge de l'appareil retarde (docs/adr/0078).
    const updated: Character = {
      ...withoutDeletion(character),
      id,
      updatedAt: this.stamp(existing),
    };
    const next = [...characters];
    next[index] = updated;
    this.writeLocal(next);
    return updated;
  }

  /**
   * Import (docs/adr/0075, règle d, précisée par docs/adr/0078) : une fiche qui en remplace une de
   * l'appareil, supprimée comprise, compte comme une modification faite à cet instant, pour qu'une
   * sauvegarde restaure sur tous les appareils du compte. Une fiche identique n'est pas réécrite ;
   * une fiche nouvelle garde sa date. Une fiche importée n'est jamais supprimée.
   */
  async upsertMany(characters: Character[]): Promise<UpsertManyResult> {
    const byId = new Map(this.store.read().map((character) => [character.id, character]));
    let added = 0;
    let updated = 0;
    let skipped = 0;
    for (const incoming of characters) {
      const character = withoutDeletion(incoming);
      const existing = byId.get(character.id);
      if (!existing) {
        byId.set(character.id, character);
        added += 1;
      } else if (isLive(existing) && deepEqual(existing, character)) {
        skipped += 1;
      } else {
        byId.set(character.id, { ...character, updatedAt: this.stamp(existing) });
        // Une fiche supprimée qui revient est, pour le joueur, une fiche ajoutée à sa liste.
        if (isLive(existing)) updated += 1;
        else added += 1;
      }
    }
    if (added + updated > 0) this.writeLocal([...byId.values()]);
    return { added, updated, skipped };
  }

  /** Suppression logique (docs/adr/0075, règle a) : la fiche reste, marquée supprimée. */
  async delete(id: string): Promise<void> {
    const characters = this.store.read();
    const index = characters.findIndex((existing) => existing.id === id && isLive(existing));
    const existing = characters[index];
    if (!existing) return;
    const at = this.stamp(existing);
    const next = [...characters];
    next[index] = { ...existing, updatedAt: at, deletedAt: at };
    this.writeLocal(next);
  }

  // --- Synchronisation (docs/adr/0078) : hors du contrat des stores, réservé au moteur. ---------

  async inspectAll(): Promise<{ documents: Character[]; readable: boolean }> {
    const { data, readable } = this.store.inspect();
    return { documents: data, readable };
  }

  async applyRemote(character: Character): Promise<boolean> {
    const { data: characters, readable } = this.store.inspect();
    if (!readable) {
      throw new Error("Stockage local des personnages illisible : rien n'est écrit par-dessus.");
    }
    const index = characters.findIndex((existing) => existing.id === character.id);
    const existing = characters[index];
    if (!remoteVersionWins(existing, character)) return false;
    // Telle quelle, `updatedAt` compris : passer par `update` en ferait une modification locale.
    const next = [...characters];
    if (existing) next[index] = character;
    else next.push(character);
    this.store.write(next);
    return true;
  }
}
