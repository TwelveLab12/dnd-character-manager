import { create } from "zustand";
import type { StoreApi, UseBoundStore } from "zustand";
import type { Spell } from "@/domain/spell";
import type { SpellRepository, UpsertManyResult } from "@/repositories/contracts/spell-repository";

export interface SpellStoreState {
  spells: Spell[];
  isLoading: boolean;
  error: string | null;
  load: () => Promise<void>;
  /**
   * Relit le repository sans écran de chargement, après une version reçue d'un autre appareil
   * (docs/adr/0075, règle b).
   */
  refresh: () => Promise<void>;
  upsertMany: (spells: Spell[]) => Promise<UpsertManyResult>;
  remove: (id: string) => Promise<void>;
}

export type SpellStoreHook = UseBoundStore<StoreApi<SpellStoreState>>;

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown error";
}

/** Voir docs/adr/0003-zustand-stores-over-repositories.md. */
export function createSpellStore(repository: SpellRepository): SpellStoreHook {
  return create<SpellStoreState>((set, get) => ({
    spells: [],
    isLoading: false,
    error: null,

    load: async () => {
      set({ isLoading: true, error: null });
      try {
        const spells = await repository.list();
        set({ spells, isLoading: false });
      } catch (error) {
        set({ error: toErrorMessage(error), isLoading: false });
      }
    },

    refresh: async () => {
      try {
        set({ spells: await repository.list(), error: null });
      } catch (error) {
        set({ error: toErrorMessage(error) });
      }
    },

    upsertMany: async (spells) => {
      const result = await repository.upsertMany(spells);
      // Relu plutôt que fusionné : le repository date à l'instant présent un sort qui en remplace
      // un, et restaure un sort supprimé (docs/adr/0075, règle d).
      set({ spells: await repository.list() });
      return result;
    },

    remove: async (id) => {
      await repository.delete(id);
      set({ spells: get().spells.filter((existing) => existing.id !== id) });
    },
  }));
}
