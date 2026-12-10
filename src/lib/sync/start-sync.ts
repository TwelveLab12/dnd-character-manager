import type { SyncedDocument } from "./documents";
import type { RemoteDocumentStore } from "./remote";
import { syncOnce, type SyncKind, type SyncResult } from "./sync";
import {
  createSyncController,
  type SyncController,
  type SyncControllerOptions,
} from "./sync-controller";
import type { SyncStateStore } from "./sync-state";

/** Ce que le navigateur apporte à la synchronisation, remplaçable dans les tests. */
export interface SyncEnvironment {
  isOnline(): boolean;
  /** Prévient quand le réseau tombe ou revient. */
  onOnlineChange(listener: (online: boolean) => void): () => void;
  /** Prévient quand l'application redevient visible (retour sur l'onglet, déverrouillage). */
  onVisible(listener: () => void): () => void;
}

export function browserSyncEnvironment(): SyncEnvironment {
  return {
    isOnline: () => navigator.onLine,
    onOnlineChange(listener) {
      const up = () => listener(true);
      const down = () => listener(false);
      window.addEventListener("online", up);
      window.addEventListener("offline", down);
      return () => {
        window.removeEventListener("online", up);
        window.removeEventListener("offline", down);
      };
    },
    onVisible(listener) {
      const onChange = () => {
        if (document.visibilityState === "visible") listener();
      };
      document.addEventListener("visibilitychange", onChange);
      return () => document.removeEventListener("visibilitychange", onChange);
    },
  };
}

export interface StartSyncOptions {
  userId: string;
  remote: RemoteDocumentStore;
  state: SyncStateStore;
  kinds: readonly SyncKind<SyncedDocument>[];
  /** Abonnements aux écritures locales (`onLocalWrite` des repositories) : chacune demande une passe. */
  localWrites: readonly ((listener: () => void) => () => void)[];
  env: SyncEnvironment;
  /** Une version reçue a changé le contenu de l'appareil : l'interface se recharge (règle b). */
  onRemoteChange?: (kind: string) => void;
  controller?: Partial<
    Pick<SyncControllerOptions<SyncResult>, "debounceMs" | "retryBaseMs" | "retryMaxMs">
  >;
}

export interface SyncRuntime {
  controller: SyncController<SyncResult>;
  /** Débranche tout (déconnexion, démontage). */
  stop(): void;
}

/**
 * Met la synchronisation en marche pour un compte (docs/adr/0078) : une première passe tout de
 * suite, puis après chaque écriture locale, au retour du réseau et au retour sur l'application.
 * Ni Realtime ni passe périodique pour le 19/12.
 */
export function startSync({
  userId,
  remote,
  state,
  kinds,
  localWrites,
  env,
  onRemoteChange,
  controller: controllerOptions,
}: StartSyncOptions): SyncRuntime {
  const controller = createSyncController<SyncResult>({
    run: () => syncOnce({ userId, remote, state, kinds, onRemoteChange }),
    online: env.isOnline(),
    ...controllerOptions,
  });
  const stops = [
    ...localWrites.map((subscribe) => subscribe(() => controller.requestSync())),
    env.onOnlineChange((online) => controller.setOnline(online)),
    env.onVisible(() => controller.requestSync()),
  ];
  controller.syncNow();
  return {
    controller,
    stop() {
      for (const stop of stops) stop();
      controller.stop();
    },
  };
}
