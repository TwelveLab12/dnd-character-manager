import type { Character } from "@/domain/character";
import type { AuthService, AuthSession, AuthUser } from "@/lib/auth/auth-service";
import { characterSyncKind } from "./character-sync";
import { checkConsent, type ConsentRequest, type ConsentStore } from "./consent";
import type { LocalDocuments, SyncedDocument } from "./documents";
import type { RemoteDocumentStore } from "./remote";
import { spellSyncKind, type SyncedSpell } from "./spell-sync";
import {
  startSync,
  type StartSyncOptions,
  type SyncEnvironment,
  type SyncRuntime,
} from "./start-sync";
import type { SyncKind, SyncResult } from "./sync";
import type { SyncState } from "./sync-controller";
import type { SyncStateStore } from "./sync-state";

export type AccountState =
  /** Aucun projet Supabase dans ce build, ou le module n'a pas pu se charger : tout reste local. */
  | { status: "unavailable" }
  | { status: "loading" }
  | { status: "signed-out" }
  /**
   * Connecté, mais l'appareil a des documents que l'accord ne couvre pas : rien ne part ni n'arrive
   * avant la réponse (#242), même pour une sorte déjà synchronisée (docs/adr/0079).
   */
  | ({ status: "consent"; user: AuthUser } & ConsentRequest)
  | { status: "signed-in"; user: AuthUser; sync: SyncState<SyncResult> };

/** Les documents d'une sorte sur l'appareil, et de quoi savoir quand ils changent. */
type WatchedDocuments<T extends SyncedDocument> = LocalDocuments<T> & {
  onLocalWrite(listener: () => void): () => void;
};

export interface AccountSyncDeps {
  auth: AuthService;
  characters: WatchedDocuments<Character>;
  spells: WatchedDocuments<SyncedSpell>;
  state: SyncStateStore & ConsentStore;
  makeRemote: (userId: string) => RemoteDocumentStore;
  env: SyncEnvironment;
  /** Une version reçue a changé le contenu de l'appareil : l'interface se recharge. */
  onRemoteChange?: (kind: string) => void;
  controller?: StartSyncOptions["controller"];
}

/**
 * Le compte et la synchronisation, hors de React (testable seul) : suit la session, demande l'accord
 * avant le premier envoi d'un appareil, met la synchronisation en marche à la connexion et l'arrête à
 * la déconnexion. Adapté de workout-manager (docs/adr/0075, règle 4).
 */
export class AccountSync {
  private readonly deps: AccountSyncDeps;
  /** Les personnages d'abord : ce sont eux que le joueur attend sur un appareil neuf. */
  private readonly kinds: readonly SyncKind<SyncedDocument>[];
  private state: AccountState = { status: "loading" };
  private readonly listeners = new Set<() => void>();
  private runtime: SyncRuntime | null = null;
  private stopRuntimeSubscription: (() => void) | null = null;
  private currentUserId: string | null = null;
  /** Invalide une résolution de session en cours quand une plus récente arrive. */
  private generation = 0;

  constructor(deps: AccountSyncDeps) {
    this.deps = deps;
    this.kinds = [characterSyncKind(deps.characters), spellSyncKind(deps.spells)];
  }

  getState = (): AccountState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private setState(next: AccountState) {
    this.state = next;
    for (const listener of this.listeners) listener();
  }

  /** Commence à suivre la session. Rend la fonction qui arrête tout (démontage). */
  start = (): (() => void) => {
    const { auth } = this.deps;
    let stopped = false;
    const stopListening = auth.onChange((session) => {
      if (!stopped) void this.apply(session);
    });
    auth.getSession().then(
      (session) => {
        // Une session déjà arrivée par onChange l'emporte sur cette première lecture.
        if (!stopped && this.state.status === "loading") void this.apply(session);
      },
      () => {
        if (!stopped && this.state.status === "loading") void this.apply(null);
      },
    );
    return () => {
      stopped = true;
      this.generation += 1;
      stopListening();
      this.stopRuntime();
    };
  };

  private async apply(session: AuthSession | null) {
    const generation = ++this.generation;
    if (!session) {
      this.currentUserId = null;
      this.stopRuntime();
      this.setState({ status: "signed-out" });
      return;
    }
    const { user } = session;
    // Un jeton renouvelé pour le même compte ne relance rien.
    if (
      this.currentUserId === user.id &&
      (this.state.status === "signed-in" || this.state.status === "consent")
    ) {
      return;
    }
    this.currentUserId = user.id;
    this.stopRuntime();

    const check = await checkConsent(this.deps.state, this.kinds, user.id);
    if (generation !== this.generation) return;
    if (check.status === "needed") {
      this.setState({ ...check, status: "consent", user });
      return;
    }
    this.startRuntime(user);
  }

  private startRuntime(user: AuthUser) {
    const { characters, spells, state, makeRemote, env, onRemoteChange, controller } = this.deps;
    const runtime = startSync({
      userId: user.id,
      remote: makeRemote(user.id),
      state,
      kinds: this.kinds,
      localWrites: [characters, spells].map(
        (documents) => (listener: () => void) => documents.onLocalWrite(listener),
      ),
      env,
      onRemoteChange,
      controller,
    });
    this.runtime = runtime;
    const publish = () =>
      this.setState({ status: "signed-in", user, sync: runtime.controller.getState() });
    this.stopRuntimeSubscription = runtime.controller.subscribe(publish);
    publish();
  }

  private stopRuntime() {
    this.stopRuntimeSubscription?.();
    this.runtime?.stop();
    this.runtime = null;
    this.stopRuntimeSubscription = null;
  }

  // --- Actions du joueur -----------------------------------------------------------------------

  /** « Réunir avec mon compte » : retient l'accord pour ce compte, puis met la synchronisation en marche. */
  grantConsent = async (): Promise<void> => {
    if (this.state.status !== "consent") return;
    const { user } = this.state;
    await this.deps.state.grantConsent(
      user.id,
      this.kinds.map(({ kind }) => kind),
    );
    if (this.currentUserId !== user.id || this.state.status !== "consent") return;
    this.startRuntime(user);
  };

  /** Passe tout de suite, sans attendre. */
  syncNow = (): void => {
    this.runtime?.controller.syncNow();
  };

  /**
   * Ferme la session de cet appareil. La synchronisation s'arrête avant, et reprend si la
   * déconnexion échoue. Sert aussi de refus de l'accord : « Ne pas synchroniser cet appareil ».
   */
  signOut = async (): Promise<void> => {
    const state = this.state;
    this.stopRuntime();
    try {
      await this.deps.auth.signOut();
    } catch (error) {
      if (state.status === "signed-in" && this.currentUserId === state.user.id && !this.runtime) {
        this.startRuntime(state.user);
      }
      throw error;
    }
    await this.apply(null);
  };
}
