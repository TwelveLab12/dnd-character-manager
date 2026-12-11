import { beforeEach, describe, expect, it } from "vitest";
import { LocalStorageSyncStateStore } from "./local-storage-sync-state";

const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";

describe("LocalStorageSyncStateStore", () => {
  let state: LocalStorageSyncStateStore;

  beforeEach(() => {
    window.localStorage.clear();
    state = new LocalStorageSyncStateStore();
  });

  it("starts empty for any account and kind", async () => {
    expect(await state.getCursor(ALICE, "character")).toBeNull();
    expect(await state.knownRemote(ALICE, "character")).toEqual(new Map());
    expect(await state.rejectedVersions(ALICE, "character")).toEqual(new Map());
    expect(await state.unreadable(ALICE, "character")).toEqual(new Set());
  });

  it("keeps the cursor as the server gave it, per account and per kind", async () => {
    const cursor = { syncedAt: "2026-12-10T16:13:55.133584+00:00", id: "a" };
    await state.setCursor(ALICE, "character", cursor);
    expect(await new LocalStorageSyncStateStore().getCursor(ALICE, "character")).toEqual(cursor);
    expect(await state.getCursor(ALICE, "spell")).toBeNull();
    expect(await state.getCursor(BOB, "character")).toBeNull();
  });

  it("remembers the version the server holds, and the refused versions", async () => {
    await state.markSynced(ALICE, "character", "a", "T1");
    await state.markSynced(ALICE, "character", "b", "T2");
    await state.markSynced(ALICE, "character", "a", "T3");
    await state.markRejected(ALICE, "character", "big", "T4");
    expect(await state.knownRemote(ALICE, "character")).toEqual(
      new Map([
        ["a", "T3"],
        ["b", "T2"],
      ]),
    );
    expect(await state.rejectedVersions(ALICE, "character")).toEqual(new Map([["big", "T4"]]));
    expect(await state.knownRemote(BOB, "character")).toEqual(new Map());
  });

  it("adds and removes unreadable documents", async () => {
    await state.setUnreadable(ALICE, "character", "x", true);
    await state.setUnreadable(ALICE, "character", "x", true);
    await state.setUnreadable(ALICE, "character", "y", true);
    expect(await state.unreadable(ALICE, "character")).toEqual(new Set(["x", "y"]));
    await state.setUnreadable(ALICE, "character", "x", false);
    expect(await state.unreadable(ALICE, "character")).toEqual(new Set(["y"]));
  });

  it("remembers consent per account, and tells when another account already has it", async () => {
    expect(await state.hasConsent(ALICE)).toBe(false);
    expect(await state.consentedByOtherAccount(BOB)).toBe(false);

    await state.markSynced(ALICE, "character", "a", "T1");
    await state.grantConsent(ALICE);

    expect(await state.hasConsent(ALICE)).toBe(true);
    expect(await state.hasConsent(BOB)).toBe(false);
    expect(await state.consentedByOtherAccount(BOB)).toBe(true);
    expect(await state.consentedByOtherAccount(ALICE)).toBe(false);
    // L'accord ne touche pas à l'état de synchronisation du compte.
    expect(await state.knownRemote(ALICE, "character")).toEqual(new Map([["a", "T1"]]));
  });

  it("is stored apart from the characters", async () => {
    await state.markSynced(ALICE, "character", "a", "T1");
    expect(window.localStorage.getItem("dnd-character-manager:v1:sync")).toContain(ALICE);
    expect(window.localStorage.getItem("dnd-character-manager:v1:characters")).toBeNull();
  });
});
