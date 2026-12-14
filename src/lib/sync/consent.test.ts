import { beforeEach, describe, expect, it } from "vitest";
import { LocalStorageCharacterRepository } from "@/repositories/local-storage/local-storage-character-repository";
import { LocalStorageSyncStateStore } from "@/repositories/local-storage/local-storage-sync-state";
import { LocalStorageSpellRepository } from "@/repositories/local-storage/local-storage-spell-repository";
import { makeTestCharacter, makeTestSpell } from "@/test/fixtures";
import { MemoryStorage } from "@/test/memory-storage";
import { checkConsent } from "./consent";
import { CHARACTER_KIND, SPELL_KIND } from "./kinds";

const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";

let storage: MemoryStorage;
let characters: LocalStorageCharacterRepository;
let spells: LocalStorageSpellRepository;
let state: LocalStorageSyncStateStore;

const check = (userId: string) =>
  checkConsent(
    state,
    [
      { kind: CHARACTER_KIND, local: characters },
      { kind: SPELL_KIND, local: spells },
    ],
    userId,
  );

/** L'accord donné par une version qui ne synchronisait que les personnages. */
function consentFromBeforeSpells(userId: string) {
  storage.setItem(
    "dnd-character-manager:v1:sync",
    JSON.stringify({
      schemaVersion: 1,
      data: { accounts: { [userId]: { consentedAt: "2026-12-11T17:00:00.000Z", kinds: {} } } },
    }),
  );
}

beforeEach(() => {
  storage = new MemoryStorage();
  characters = new LocalStorageCharacterRepository({ storage });
  spells = new LocalStorageSpellRepository({ storage });
  state = new LocalStorageSyncStateStore({ storage });
});

describe("checkConsent (#242)", () => {
  it("ne demande rien pour un appareil vide, et retient l'accord", async () => {
    expect(await check(ALICE)).toEqual({ status: "granted" });
    expect(await state.consentedKinds(ALICE)).toEqual(new Set([CHARACTER_KIND, SPELL_KIND]));
  });

  it("demande dès qu'une fiche est sur l'appareil, et compte les fiches visibles", async () => {
    await characters.create(makeTestCharacter({ id: "yomi" }));
    await characters.create(makeTestCharacter({ id: "murrik" }));
    await characters.delete("murrik");

    expect(await check(ALICE)).toEqual({
      status: "needed",
      localCounts: { character: 1 },
      deletedCounts: { character: 1 },
      unreadable: [],
      alreadySyncing: false,
      otherAccount: false,
    });
    expect(await state.consentedKinds(ALICE)).toEqual(new Set());
  });

  it("demande aussi quand l'appareil ne garde que des suppressions", async () => {
    await characters.create(makeTestCharacter({ id: "yomi" }));
    await characters.delete("yomi");
    expect(await check(ALICE)).toMatchObject({
      status: "needed",
      localCounts: { character: 0 },
      deletedCounts: { character: 1 },
    });
  });

  it("demande quand le stockage ne se lit pas : on ne sait pas ce qu'il contient", async () => {
    storage.setItem(
      "dnd-character-manager:v1:characters",
      JSON.stringify({ schemaVersion: 99, data: [] }),
    );
    expect(await check(ALICE)).toMatchObject({ status: "needed" });
  });

  it("ne redemande pas à un compte qui a répondu", async () => {
    await characters.create(makeTestCharacter({ id: "yomi" }));
    await state.grantConsent(ALICE, [CHARACTER_KIND, SPELL_KIND]);
    expect(await check(ALICE)).toEqual({ status: "granted" });
  });

  it("signale un appareil qui a déjà servi avec un autre compte", async () => {
    await characters.create(makeTestCharacter({ id: "yomi" }));
    await state.grantConsent(ALICE, [CHARACTER_KIND, SPELL_KIND]);
    expect(await check(BOB)).toEqual({
      status: "needed",
      localCounts: { character: 1 },
      deletedCounts: {},
      unreadable: [],
      alreadySyncing: false,
      otherAccount: true,
    });
  });

  it("compte les personnages et les sorts à part", async () => {
    await characters.create(makeTestCharacter({ id: "yomi" }));
    await spells.upsertMany([makeTestSpell({ id: "soin" }), makeTestSpell({ id: "aide" })]);
    expect(await check(ALICE)).toMatchObject({ localCounts: { character: 1, spell: 2 } });
  });

  it("compte les suppressions par sorte, à côté de ce qui reste visible (#254)", async () => {
    await characters.create(makeTestCharacter({ id: "yomi" }));
    await spells.upsertMany(["soin", "aide", "lueur"].map((id) => makeTestSpell({ id })));
    await spells.delete("aide");
    await spells.delete("lueur");
    expect(await check(ALICE)).toMatchObject({
      localCounts: { character: 1, spell: 1 },
      deletedCounts: { spell: 2 },
    });
    expect(await check(ALICE)).not.toHaveProperty("deletedCounts.character");
  });

  it("demande pour un appareil qui n'a que des sorts", async () => {
    await spells.upsertMany([makeTestSpell({ id: "soin" })]);
    expect(await check(ALICE)).toMatchObject({ status: "needed", localCounts: { spell: 1 } });
  });

  describe("accord donné avant que les sorts se synchronisent (docs/adr/0079)", () => {
    it("redemande pour les sorts de l'appareil, et pour eux seuls", async () => {
      consentFromBeforeSpells(ALICE);
      await characters.create(makeTestCharacter({ id: "yomi" }));
      await spells.upsertMany([makeTestSpell({ id: "soin" })]);

      expect(await check(ALICE)).toEqual({
        status: "needed",
        localCounts: { spell: 1 },
        deletedCounts: {},
        unreadable: [],
        alreadySyncing: true,
        otherAccount: false,
      });
      await state.grantConsent(ALICE, [CHARACTER_KIND, SPELL_KIND]);
      expect(await check(ALICE)).toEqual({ status: "granted" });
    });

    it("ne redemande rien à un appareil sans sorts, qui recevra ceux du compte", async () => {
      consentFromBeforeSpells(ALICE);
      await characters.create(makeTestCharacter({ id: "yomi" }));
      expect(await check(ALICE)).toEqual({ status: "granted" });
      expect(await state.consentedKinds(ALICE)).toEqual(new Set([CHARACTER_KIND, SPELL_KIND]));
    });
  });
});
