import { describe, expect, it } from "vitest";
import type { AccountState } from "@/lib/sync/account-sync";
import type { SyncResult } from "@/lib/sync/sync";
import { LocalStorageUnreadableError } from "@/lib/sync/sync";
import type { SyncState } from "@/lib/sync/sync-controller";
import { syncResult } from "@/test/fake-account-sync";
import {
  advanceAnnouncer,
  INITIAL_ANNOUNCER,
  indicatorOfSync,
  syncErrorMessage,
  syncIndicator,
  type SyncIndicatorStatus,
} from "./sync-indicator";

const user = { id: "u1", email: "joueur@example.com" };
const sync = (state: Partial<SyncState<SyncResult>> = {}): SyncState<SyncResult> => ({
  status: "idle",
  lastSyncedAt: new Date("2026-12-11T10:42:00Z"),
  lastResult: syncResult(),
  error: null,
  ...state,
});

describe("syncIndicator", () => {
  it("ne montre rien sans compte connecté", () => {
    for (const status of ["unavailable", "loading", "signed-out"] as const) {
      expect(syncIndicator({ status } as AccountState)).toBeNull();
    }
  });

  it("signale un accord attendu", () => {
    expect(
      syncIndicator({
        status: "consent",
        user,
        localCounts: { character: 2 },
        deletedCounts: {},
        unreadable: [],
        alreadySyncing: false,
        otherAccount: false,
      }),
    ).toEqual({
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

  it("signale les documents écartés de la dernière passe, par sorte", () => {
    expect(
      indicatorOfSync(
        sync({
          lastResult: syncResult({ character: { pushed: 3 }, spell: { invalid: 1, rejected: 2 } }),
        }),
      ),
    ).toEqual({
      status: "skipped",
      documents: [{ kind: "spell", invalid: 1, rejected: 2 }],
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
    expect(syncErrorMessage(new LocalStorageUnreadableError("character"))).toEqual({
      message: expect.stringMatching(/^les personnages .* Rien n'est envoyé ni reçu/),
      retrying: false,
    });
    expect(syncErrorMessage(new LocalStorageUnreadableError("spell"))).toEqual({
      message: expect.stringMatching(
        /^les sorts .* La synchronisation de vos personnages, elle, continue\.$/,
      ),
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

  it("annonce des éléments écartés", () => {
    expect(run("syncing", "skipped")).toMatchObject({
      text: expect.stringContaining("sauf pour certains éléments"),
    });
  });

  it("annonce l'attente de l'accord, sauf sur la page Compte où le focus va à la question", () => {
    expect(run("consent")).toMatchObject({
      text: "Synchronisation en attente de votre accord. Le détail est sur la page Compte.",
      urgent: false,
    });
    expect(
      advanceAnnouncer(INITIAL_ANNOUNCER, "consent", { onAccountPage: true }).announcement,
    ).toBeNull();
  });

  it("annonce la fin de l'envoi qui suit l'accord : il peut durer (RGAA 7.5)", () => {
    // L'attente n'est plus vraie dès la réponse.
    expect(run("consent", "syncing")).toMatchObject({ text: "" });
    expect(run("consent", "syncing", "synced")).toMatchObject({
      text: "Vos personnages et vos sorts sont synchronisés avec ce compte.",
      urgent: false,
    });
    // Les passes suivantes restent muettes : l'annonce ne change pas.
    expect(run("consent", "syncing", "synced", "syncing", "synced")).toEqual(
      run("consent", "syncing", "synced"),
    );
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
    expect(onAccount.announcement?.text).toBe("La synchronisation a échoué.");
    expect(run("synced", "error")?.text).toBe(
      "La synchronisation a échoué. Le détail est sur la page Compte.",
    );
  });

  it("ne prend pas une reconnexion pour un rétablissement", () => {
    expect(run("synced", "offline", null, "syncing", "synced")).toMatchObject({ count: 1 });
  });
});
