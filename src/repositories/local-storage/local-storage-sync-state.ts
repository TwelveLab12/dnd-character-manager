import type { ConsentStore } from "@/lib/sync/consent";
import { CHARACTER_KIND, type DocumentKind } from "@/lib/sync/kinds";
import type { SyncCursor, SyncStateStore } from "@/lib/sync/sync-state";
import { LocalStorageClient } from "./local-storage-client";

/** Ce que l'appareil sait du serveur pour une sorte de document. */
interface KindState {
  cursor: SyncCursor | null;
  /** Identifiant → date de la version que le serveur détient. */
  known: Record<string, string>;
  /** Identifiant → date de la version que le serveur a refusée. */
  rejected: Record<string, string>;
  /** Documents du serveur que cette version de l'application ne sait pas lire. */
  unreadable: string[];
}

interface AccountState {
  /** Date du dernier accord donné pour envoyer le contenu de l'appareil à ce compte (#242). */
  consentedAt?: string;
  /**
   * Les sortes que l'accord couvre (docs/adr/0079). Absent d'un accord donné avant les sorts : la
   * question ne parlait alors que des personnages.
   */
  consentedKinds?: string[];
  kinds: Record<string, KindState>;
}

interface SyncStateData {
  accounts: Record<string, AccountState>;
}

const emptyKind = (): KindState => ({ cursor: null, known: {}, rejected: {}, unreadable: [] });

function coveredKinds(account: AccountState | undefined): ReadonlySet<string> {
  if (account?.consentedAt === undefined) return new Set();
  return new Set(account.consentedKinds ?? [CHARACTER_KIND]);
}

/**
 * L'état de synchronisation (docs/adr/0075, règle 4) dans sa propre clé localStorage, à part des
 * fiches, par compte puis par sorte. Chaque méthode lit puis écrit d'un bloc : deux onglets ouverts
 * ne perdent au pire qu'une information, et la passe suivante la retrouve.
 */
export class LocalStorageSyncStateStore implements SyncStateStore, ConsentStore {
  private readonly store: LocalStorageClient<SyncStateData>;

  constructor({ storage }: { storage?: Storage } = {}) {
    this.store = new LocalStorageClient<SyncStateData>("sync", { accounts: {} }, { storage });
  }

  private read(userId: string, kind: string): KindState {
    return { ...emptyKind(), ...this.store.read().accounts[userId]?.kinds[kind] };
  }

  private updateAccount(userId: string, change: (account: AccountState) => AccountState): void {
    const data = this.store.read();
    const account = data.accounts[userId] ?? { kinds: {} };
    this.store.write({ ...data, accounts: { ...data.accounts, [userId]: change(account) } });
  }

  private update(userId: string, kind: string, change: (state: KindState) => KindState): void {
    this.updateAccount(userId, (account) => ({
      ...account,
      kinds: { ...account.kinds, [kind]: change({ ...emptyKind(), ...account.kinds[kind] }) },
    }));
  }

  async consentedKinds(userId: string): Promise<ReadonlySet<string>> {
    return coveredKinds(this.store.read().accounts[userId]);
  }

  async grantConsent(userId: string, kinds: readonly DocumentKind[]): Promise<void> {
    this.updateAccount(userId, (account) => ({
      ...account,
      consentedAt: new Date().toISOString(),
      consentedKinds: [...new Set([...coveredKinds(account), ...kinds])],
    }));
  }

  async consentedByOtherAccount(userId: string): Promise<boolean> {
    return Object.entries(this.store.read().accounts).some(
      ([other, account]) => other !== userId && account.consentedAt !== undefined,
    );
  }

  async getCursor(userId: string, kind: string): Promise<SyncCursor | null> {
    return this.read(userId, kind).cursor;
  }

  async setCursor(userId: string, kind: string, cursor: SyncCursor): Promise<void> {
    this.update(userId, kind, (state) => ({ ...state, cursor }));
  }

  async knownRemote(userId: string, kind: string): Promise<Map<string, string>> {
    return new Map(Object.entries(this.read(userId, kind).known));
  }

  async markSynced(userId: string, kind: string, id: string, updatedAt: string): Promise<void> {
    this.update(userId, kind, (state) => ({
      ...state,
      known: { ...state.known, [id]: updatedAt },
    }));
  }

  async rejectedVersions(userId: string, kind: string): Promise<Map<string, string>> {
    return new Map(Object.entries(this.read(userId, kind).rejected));
  }

  async markRejected(userId: string, kind: string, id: string, updatedAt: string): Promise<void> {
    this.update(userId, kind, (state) => ({
      ...state,
      rejected: { ...state.rejected, [id]: updatedAt },
    }));
  }

  async unreadable(userId: string, kind: string): Promise<Set<string>> {
    return new Set(this.read(userId, kind).unreadable);
  }

  async setUnreadable(
    userId: string,
    kind: string,
    id: string,
    unreadable: boolean,
  ): Promise<void> {
    const current = this.read(userId, kind).unreadable;
    if (current.includes(id) === unreadable) return;
    this.update(userId, kind, (state) => ({
      ...state,
      unreadable: unreadable
        ? [...state.unreadable, id]
        : state.unreadable.filter((other) => other !== id),
    }));
  }
}
