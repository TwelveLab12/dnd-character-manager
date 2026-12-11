export type SyncStatus = "idle" | "syncing" | "error" | "offline";

export interface SyncState<Result = unknown> {
  status: SyncStatus;
  /** Dernière passe réussie, ou `null` tant qu'il n'y en a pas eu. */
  lastSyncedAt: Date | null;
  /** Ce qu'a rendu la dernière passe réussie (documents écartés, par exemple), ou `null`. */
  lastResult: Result | null;
  /**
   * Dernière erreur, tant que la passe suivante n'a pas réussi. Oubliée au retour du réseau, qui
   * repart de zéro : une coupure de réseau n'est pas une erreur à montrer.
   */
  error: unknown;
}

export interface SyncControllerOptions<Result> {
  /** Une passe de synchronisation (typiquement `syncOnce` pour un compte). */
  run: () => Promise<Result>;
  /** Premier état de la connexion ; la suite passe par `setOnline`. */
  online: boolean;
  /** Regroupe les demandes rapprochées (chaque action du mode jeu en produit une). */
  debounceMs?: number;
  retryBaseMs?: number;
  retryMaxMs?: number;
  /** Injectable pour les tests. */
  now?: () => Date;
}

export interface SyncController<Result = unknown> {
  getState(): SyncState<Result>;
  subscribe(listener: () => void): () => void;
  /** Demande une passe : regroupée avec les demandes proches, jamais en parallèle d'une autre. */
  requestSync(): void;
  /** Lance une passe tout de suite (« Synchroniser maintenant »), sans attendre le regroupement. */
  syncNow(): void;
  /** À brancher sur les événements `online` / `offline` du navigateur. */
  setOnline(online: boolean): void;
  /** Arrête tout : plus de passe, plus de reprise (déconnexion, démontage). */
  stop(): void;
}

/**
 * Pilote la synchronisation (docs/adr/0075, règle 4, repris de workout-manager) : quand la lancer,
 * comment la reprendre après un échec, dans quel état elle est (pour l'interface). Hors ligne, elle
 * ne tente rien ; au retour du réseau, elle repart tout de suite. Une demande reçue pendant une
 * passe en provoque une seconde, pour ne rien laisser en retard.
 */
export function createSyncController<Result>({
  run,
  online: initialOnline,
  debounceMs = 1_000,
  retryBaseMs = 2_000,
  retryMaxMs = 5 * 60_000,
  now = () => new Date(),
}: SyncControllerOptions<Result>): SyncController<Result> {
  let state: SyncState<Result> = {
    status: initialOnline ? "idle" : "offline",
    lastSyncedAt: null,
    lastResult: null,
    error: null,
  };
  let online = initialOnline;
  let stopped = false;
  let running = false;
  let again = false;
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();

  function setState(next: Partial<SyncState<Result>>) {
    state = { ...state, ...next };
    for (const listener of listeners) listener();
  }

  function schedule(delayMs: number) {
    clearTimeout(timer);
    timer = setTimeout(() => void pass(), delayMs);
  }

  async function pass() {
    if (stopped || !online) return;
    if (running) {
      again = true;
      return;
    }
    running = true;
    again = false;
    setState({ status: "syncing" });
    try {
      const result = await run();
      if (stopped) return;
      failures = 0;
      setState({ status: "idle", lastSyncedAt: now(), lastResult: result, error: null });
      if (again) schedule(debounceMs);
    } catch (error) {
      if (stopped) return;
      failures += 1;
      // Une coupure de réseau n'est pas une erreur à montrer : on attend son retour.
      setState({ status: online ? "error" : "offline", error });
      if (online) schedule(Math.min(retryBaseMs * 2 ** (failures - 1), retryMaxMs));
    } finally {
      running = false;
    }
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    requestSync() {
      if (stopped) return;
      if (running) {
        again = true;
        return;
      }
      if (online) schedule(debounceMs);
    },
    syncNow() {
      if (stopped) return;
      if (running) {
        again = true;
        return;
      }
      if (online) schedule(0);
    },
    setOnline(next) {
      if (stopped || next === online) return;
      online = next;
      if (!next) {
        clearTimeout(timer);
        if (!running) setState({ status: "offline" });
        return;
      }
      failures = 0;
      // La passe part tout de suite : l'état ne repasse pas par un faux « à jour », qui
      // s'annoncerait comme un rétablissement avant qu'elle ait réussi (#244).
      setState({ status: "syncing", error: null });
      schedule(0);
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      listeners.clear();
    },
  };
}
