import { describe, expect, it } from "vitest";
import type { AccountState } from "@/lib/sync/account-sync";
import type { SyncResult } from "@/lib/sync/sync";
import type { SyncState } from "@/lib/sync/sync-controller";
import {
  advanceAnnouncer,
  INITIAL_ANNOUNCER,
  indicatorOfSync,
  syncErrorMessage,
  syncIndicator,
  type SyncIndicatorStatus,
} from "./sync-indicator";

const user = { id: "u1", email: "joueur@example.com" };
const result = (counts: Partial<SyncResult> = {}): SyncResult => ({
  pulled: 0,
  applied: 0,
  pushed: 0,
  invalid: 0,
  rejected: 0,
  ...counts,
});
const sync = (state: Partial<SyncState<SyncResult>> = {}): SyncState<SyncResult> => ({
  status: "idle",
  lastSyncedAt: new Date("2026-12-11T10:42:00Z"),
  lastResult: result(),
  error: null,
  ...state,
});

class LocalStorageUnreadableError extends Error {
  name = "LocalStorageUnreadableError";
}

describe("syncIndicator", () => {
  it("ne montre rien sans compte connecté", () => {
    for (const status of ["unavailable", "loading", "signed-out"] as const) {
      expect(syncIndicator({ status } as AccountState)).toBeNull();
    }
  });

  it("signale un accord attendu", () => {
    expect(syncIndicator({ status: "consent", user, localCount: 2, otherAccount: false })).toEqual({
      status: "consent",
    });
  });

  it("suit la synchronisation d'un compte connecté", () => {
    expect(syncIndicator({ status: "signed-in", user, sync: sync() })).toEqual({
      status: "synced",
    });
  });
});

describe("indicatorOfSync", () => {
  it("compte une passe pas encore faite comme en cours", () => {
    expect(indicatorOfSync(sync({ lastSyncedAt: null, lastResult: null }))).toEqual({
      status: "syncing",
    });
  });

  it("signale les personnages écartés de la dernière passe", () => {
    expect(indicatorOfSync(sync({ lastResult: result({ invalid: 1, rejected: 2 }) }))).toEqual({
      status: "skipped",
      invalid: 1,
      rejected: 2,
    });
  });

  it("donne le message d'une passe en échec, et si elle sera reprise", () => {
    expect(indicatorOfSync(sync({ status: "error", error: new TypeError("fetch") }))).toEqual({
      status: "error",
      message: "le serveur ne répond pas.",
      retrying: true,
    });
    expect(indicatorOfSync(sync({ status: "offline" }))).toEqual({ status: "offline" });
  });
});

describe("syncErrorMessage", () => {
  it("ne promet pas de nouvel essai quand le stockage de l'appareil ne se lit pas", () => {
    expect(syncErrorMessage(new LocalStorageUnreadableError())).toMatchObject({
      retrying: false,
    });
  });
});

describe("advanceAnnouncer", () => {
  const run = (...statuses: (SyncIndicatorStatus | null)[]) =>
    statuses.reduce((state, status) => advanceAnnouncer(state, status), INITIAL_ANNOUNCER)
      .announcement;

  it("n'annonce ni la connexion, ni une passe réussie", () => {
    expect(run("syncing", "synced", "syncing", "synced")).toBeNull();
  });

  it("annonce un échec en urgence, une seule fois tant qu'il dure", () => {
    expect(run("synced", "syncing", "error")).toMatchObject({ urgent: true, count: 1 });
    expect(run("synced", "error", "syncing", "error")).toMatchObject({ count: 1 });
  });

  it("annonce une coupure, puis le rétablissement après la passe qui suit", () => {
    expect(run("synced", "offline")).toMatchObject({
      text: expect.stringContaining("Hors ligne"),
      urgent: false,
    });
    expect(run("synced", "offline", "syncing", "synced")).toEqual({
      text: "Synchronisation rétablie.",
      urgent: false,
      count: 2,
    });
  });

  it("annonce des personnages écartés", () => {
    expect(run("syncing", "skipped")).toMatchObject({
      text: expect.stringContaining("écartés"),
    });
  });

  it("retire une annonce devenue fausse, en gardant son compte", () => {
    // Déconnecté : l'échec n'est plus vrai.
    expect(run("synced", "error", null)).toEqual({ text: "", urgent: true, count: 1 });
    // Les personnages écartés sont repartis.
    expect(run("syncing", "skipped", "syncing", "synced")).toMatchObject({ text: "", count: 1 });
    // Le même état qui dure garde son annonce.
    expect(run("synced", "offline", "offline")).toMatchObject({
      text: expect.stringContaining("Hors ligne"),
    });
  });

  it("ne renvoie pas vers la page Compte quand on y est", () => {
    const onAccount = advanceAnnouncer(
      advanceAnnouncer(INITIAL_ANNOUNCER, "synced", { onAccountPage: true }),
      "error",
      { onAccountPage: true },
    );
    expect(onAccount.announcement?.text).toBe("La synchronisation de vos personnages a échoué.");
    expect(run("synced", "error")?.text).toBe(
      "La synchronisation de vos personnages a échoué. Le détail est sur la page Compte.",
    );
  });

  it("ne prend pas une reconnexion pour un rétablissement", () => {
    expect(run("synced", "offline", null, "syncing", "synced")).toMatchObject({ count: 1 });
  });
});
