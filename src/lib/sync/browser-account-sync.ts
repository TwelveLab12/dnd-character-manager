import { getAuthService } from "@/lib/auth";
import { getSupabaseClient } from "@/lib/supabase/client";
import type { LocalStorageCharacterRepository } from "@/repositories/local-storage/local-storage-character-repository";
import type { LocalStorageSpellRepository } from "@/repositories/local-storage/local-storage-spell-repository";
import { LocalStorageSyncStateStore } from "@/repositories/local-storage/local-storage-sync-state";
import { AccountSync } from "./account-sync";
import { browserSyncEnvironment } from "./start-sync";
import { SupabaseRemoteStore } from "./supabase-remote-store";

/**
 * Le compte et la synchronisation avec les vraies dépendances du navigateur. Chargé par `import()`
 * depuis `repository-provider.tsx`, et seulement si le build connaît un projet Supabase : sans lui,
 * supabase-js n'est jamais téléchargé (docs/adr/0075). `null` si le projet manque malgré tout.
 */
export function createBrowserAccountSync({
  characters,
  spells,
  onRemoteChange,
}: {
  characters: LocalStorageCharacterRepository;
  spells: LocalStorageSpellRepository;
  onRemoteChange: (kind: string) => void;
}): AccountSync | null {
  // D'abord le service d'authentification : il lit l'adresse d'un lien de connexion avant que le
  // client ne l'efface (src/lib/auth/index.ts).
  const auth = getAuthService();
  const client = getSupabaseClient();
  if (!auth || !client) return null;
  return new AccountSync({
    auth,
    characters,
    spells,
    state: new LocalStorageSyncStateStore(),
    makeRemote: (userId) => new SupabaseRemoteStore(client, userId),
    env: browserSyncEnvironment(),
    onRemoteChange,
  });
}
