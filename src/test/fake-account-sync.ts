import { vi } from "vitest";
import type { AccountState, AccountSync } from "@/lib/sync/account-sync";
import type { SyncResult } from "@/lib/sync/sync";
import type { SyncState } from "@/lib/sync/sync-controller";

export const SYNC_USER = { id: "u1", email: "joueur@example.com" };

export function syncResult(counts: Partial<SyncResult> = {}): SyncResult {
  return { pulled: 0, applied: 0, pushed: 0, invalid: 0, rejected: 0, ...counts };
}

export function syncState(state: Partial<SyncState<SyncResult>> = {}): SyncState<SyncResult> {
  return {
    status: "idle",
    lastSyncedAt: new Date("2026-12-11T10:42:00Z"),
    lastResult: syncResult(),
    error: null,
    ...state,
  };
}

export function signedIn(sync: Partial<SyncState<SyncResult>> = {}): AccountState {
  return { status: "signed-in", user: SYNC_USER, sync: syncState(sync) };
}

/**
 * Un compte dont le test fixe l'état à la main (`set`), pour l'interface : le vrai `AccountSync` et
 * ses passes sont testés à part.
 */
export function fakeAccountSync(initial: AccountState) {
  let state = initial;
  const listeners = new Set<() => void>();
  const fake = {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    syncNow: vi.fn(),
    grantConsent: vi.fn(async () => {}),
    signOut: vi.fn(async () => {}),
    set(next: AccountState) {
      state = next;
      for (const listener of listeners) listener();
    },
  };
  return fake as typeof fake & AccountSync;
}
