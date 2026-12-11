import { create } from "zustand";
import type { StoreApi, UseBoundStore } from "zustand";
import type { Character } from "@/domain/character";
import type {
  CharacterRepository,
  UpsertManyResult,
} from "@/repositories/contracts/character-repository";

export interface CharacterStoreState {
  characters: Character[];
  isLoading: boolean;
  error: string | null;
  load: () => Promise<void>;
  /**
   * Relit le repository sans écran de chargement, après une version reçue d'un autre appareil
   * (docs/adr/0075, règle b) : la page en cours se met à jour sans clignoter.
   */
  refresh: () => Promise<void>;
  create: (character: Character) => Promise<void>;
  update: (id: string, character: Character) => Promise<Character>;
  upsertMany: (characters: Character[]) => Promise<UpsertManyResult>;
  remove: (id: string) => Promise<void>;
}

export type CharacterStoreHook = UseBoundStore<StoreApi<CharacterStoreState>>;

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown error";
}

/**
 * Factory recevant le repository en paramètre plutôt que de l'importer — reste testable en
 * isolation avec un repository en mémoire factice, sans monter de composant React ni de Context.
 * Voir docs/adr/0003-zustand-stores-over-repositories.md.
 */
export function createCharacterStore(
  repository: CharacterRepository,
  {
    onRemove,
  }: {
    /** Données liées au personnage à supprimer avec lui (ex : son historique, docs/adr/0061). */
    onRemove?: (id: string) => Promise<void>;
  } = {},
): CharacterStoreHook {
  return create<CharacterStoreState>((set, get) => ({
    characters: [],
    isLoading: false,
    error: null,

    load: async () => {
      set({ isLoading: true, error: null });
      try {
        const characters = await repository.list();
        set({ characters, isLoading: false });
      } catch (error) {
        set({ error: toErrorMessage(error), isLoading: false });
      }
    },

    refresh: async () => {
      try {
        set({ characters: await repository.list(), error: null });
      } catch (error) {
        set({ error: toErrorMessage(error) });
      }
    },

    create: async (character) => {
      await repository.create(character);
      set({ characters: [...get().characters, character] });
    },

    update: async (id, character) => {
      const updated = await repository.update(id, character);
      set({
        characters: get().characters.map((existing) => (existing.id === id ? updated : existing)),
      });
      return updated;
    },

    upsertMany: async (characters) => {
      const result = await repository.upsertMany(characters);
      // Relu plutôt que fusionné : le repository date à l'instant présent une fiche qui en remplace
      // une, et restaure une fiche supprimée (docs/adr/0075, règle d).
      set({ characters: await repository.list() });
      return result;
    },

    remove: async (id) => {
      await repository.delete(id);
      set({ characters: get().characters.filter((existing) => existing.id !== id) });
      await onRemove?.(id);
    },
  }));
}
