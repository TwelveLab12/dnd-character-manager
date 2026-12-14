import type { Character } from "@/domain/character";
import { deepEqual } from "@/import-export/deep-equal";
import type { CharacterRepository } from "../contracts/character-repository";
import { normalizeLegacyCharacter } from "@/domain/migrations/normalize-legacy-character";
import { LocalStorageClient } from "./local-storage-client";
import {
  LocalStorageDocumentRepository,
  withoutDeletion,
} from "./local-storage-document-repository";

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

export class LocalStorageCharacterRepository
  extends LocalStorageDocumentRepository<Character>
  implements CharacterRepository
{
  /**
   * `storage` et `now` simulent un autre appareil dans les tests : son propre stockage, sa propre
   * horloge.
   */
  constructor({ storage, now }: { storage?: Storage; now?: () => Date } = {}) {
    super(
      new LocalStorageClient<Character[]>("characters", [], {
        schemaVersion: CHARACTERS_SCHEMA_VERSION,
        migrate: migrateCharacters,
        storage,
      }),
      { label: "personnages", isIdentical: deepEqual, now },
    );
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
    const index = this.liveIndex(characters, id);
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
}
