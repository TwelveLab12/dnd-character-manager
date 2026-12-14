"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import type { ReactNode } from "react";
import { isSupabaseConfigured } from "@/lib/supabase/public-env";
import type { AccountState, AccountSync } from "@/lib/sync/account-sync";
import type { ActivityLogRepository } from "./contracts/activity-log-repository";
import type { CharacterRepository } from "./contracts/character-repository";
import type { SpellRepository } from "./contracts/spell-repository";
import { LocalStorageActivityLogRepository } from "./local-storage/local-storage-activity-log-repository";
import { LocalStorageCharacterRepository } from "./local-storage/local-storage-character-repository";
import { LocalStorageSpellRepository } from "./local-storage/local-storage-spell-repository";

/** Prévient qu'une version reçue du serveur a changé le contenu de l'appareil, par sorte. */
export interface RemoteChanges {
  emit(kind: string): void;
  subscribe(listener: (kind: string) => void): () => void;
}

function createRemoteChanges(): RemoteChanges {
  const listeners = new Set<(kind: string) => void>();
  return {
    emit(kind) {
      for (const listener of listeners) listener(kind);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

interface Repositories {
  characterRepository: CharacterRepository;
  spellRepository: SpellRepository;
  activityLogRepository: ActivityLogRepository;
  remoteChanges: RemoteChanges;
}

const RepositoryContext = createContext<Repositories | null>(null);

interface AccountContextValue {
  state: AccountState;
  /** `null` tant que le module n'est pas chargé, ou sans projet Supabase. */
  account: AccountSync | null;
}

const UNAVAILABLE_STATE: AccountState = { status: "unavailable" };
const LOADING_STATE: AccountState = { status: "loading" };

const AccountContext = createContext<AccountContextValue>({
  state: UNAVAILABLE_STATE,
  account: null,
});

const noSubscription = () => () => {};

/**
 * L'état du compte, ou `fallback` tant qu'il n'existe pas. Un seul fournisseur pour les deux cas :
 * quand le module arrive, l'arbre reste le même, rien n'est démonté (ni les stores, ni une saisie).
 */
function useAccountContextValue(
  account: AccountSync | null,
  fallback: AccountState,
): AccountContextValue {
  const state = useSyncExternalStore(
    account ? account.subscribe : noSubscription,
    account ? account.getState : () => fallback,
    () => fallback,
  );
  return useMemo(() => ({ state, account }), [state, account]);
}

/** Expose l'état d'un compte déjà créé, pour les tests qui en construisent un. */
export function AccountSyncProvider({
  account,
  children,
}: {
  account: AccountSync;
  children: ReactNode;
}) {
  const value = useAccountContextValue(account, LOADING_STATE);
  return <AccountContext.Provider value={value}>{children}</AccountContext.Provider>;
}

/**
 * Point d'instanciation unique des repositories (docs/adr/0002). localStorage reste la source de
 * vérité : la synchronisation avec le compte est un module à part, branché ici (docs/adr/0075).
 * Il n'est chargé, par `import()`, que dans le navigateur et si le build connaît un projet
 * Supabase ; il ne fait rien avant une connexion, ni avant l'accord du joueur (#242).
 */
export function RepositoryProvider({ children }: { children: ReactNode }) {
  const { repositories, localCharacters, localSpells } = useMemo(() => {
    const characterRepository = new LocalStorageCharacterRepository();
    const spellRepository = new LocalStorageSpellRepository();
    return {
      localCharacters: characterRepository,
      localSpells: spellRepository,
      repositories: {
        characterRepository,
        spellRepository,
        activityLogRepository: new LocalStorageActivityLogRepository(),
        remoteChanges: createRemoteChanges(),
      } satisfies Repositories,
    };
  }, []);

  const [account, setAccount] = useState<AccountSync | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    let cancelled = false;
    let stop: (() => void) | undefined;
    import("@/lib/sync/browser-account-sync").then(
      ({ createBrowserAccountSync }) => {
        if (cancelled) return;
        const created = createBrowserAccountSync({
          characters: localCharacters,
          spells: localSpells,
          onRemoteChange: (kind) => repositories.remoteChanges.emit(kind),
        });
        if (!created) {
          setFailed(true);
          return;
        }
        stop = created.start();
        setAccount(created);
      },
      (error: unknown) => {
        // Sans le module, l'application reste locale : rien n'est perdu, rien n'est envoyé.
        console.error("Synchronisation indisponible :", error);
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [localCharacters, localSpells, repositories]);

  const accountValue = useAccountContextValue(
    account,
    isSupabaseConfigured() && !failed ? LOADING_STATE : UNAVAILABLE_STATE,
  );

  return (
    <RepositoryContext.Provider value={repositories}>
      <AccountContext.Provider value={accountValue}>{children}</AccountContext.Provider>
    </RepositoryContext.Provider>
  );
}

function useRepositories(): Repositories {
  const context = useContext(RepositoryContext);
  if (!context) {
    throw new Error("useRepositories must be used within a RepositoryProvider");
  }
  return context;
}

export function useCharacterRepository(): CharacterRepository {
  return useRepositories().characterRepository;
}

export function useSpellRepository(): SpellRepository {
  return useRepositories().spellRepository;
}

export function useActivityLogRepository(): ActivityLogRepository {
  return useRepositories().activityLogRepository;
}

/** Les versions reçues du serveur, pour qu'un store se recharge (src/stores/store-provider.tsx). */
export function useRemoteChanges(): RemoteChanges {
  return useRepositories().remoteChanges;
}

/** Le compte et l'état de la synchronisation ; « indisponible » hors d'un RepositoryProvider. */
export function useAccountSync(): AccountContextValue {
  return useContext(AccountContext);
}
