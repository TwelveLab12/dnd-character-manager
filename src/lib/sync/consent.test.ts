import { beforeEach, describe, expect, it } from "vitest";
import { LocalStorageCharacterRepository } from "@/repositories/local-storage/local-storage-character-repository";
import { LocalStorageSyncStateStore } from "@/repositories/local-storage/local-storage-sync-state";
import { makeTestCharacter } from "@/test/fixtures";
import { MemoryStorage } from "@/test/memory-storage";
import { checkConsent } from "./consent";

const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";

let storage: MemoryStorage;
let characters: LocalStorageCharacterRepository;
let state: LocalStorageSyncStateStore;

beforeEach(() => {
  storage = new MemoryStorage();
  characters = new LocalStorageCharacterRepository({ storage });
  state = new LocalStorageSyncStateStore({ storage });
});

describe("checkConsent (#242)", () => {
  it("ne demande rien pour un appareil vide, et retient l'accord", async () => {
    expect(await checkConsent(state, characters, ALICE)).toEqual({ status: "granted" });
    expect(await state.hasConsent(ALICE)).toBe(true);
  });

  it("demande dès qu'une fiche est sur l'appareil, et compte les fiches visibles", async () => {
    await characters.create(makeTestCharacter({ id: "yomi" }));
    await characters.create(makeTestCharacter({ id: "murrik" }));
    await characters.delete("murrik");

    expect(await checkConsent(state, characters, ALICE)).toEqual({
      status: "needed",
      localCount: 1,
      otherAccount: false,
    });
    expect(await state.hasConsent(ALICE)).toBe(false);
  });

  it("demande aussi quand l'appareil ne garde que des suppressions", async () => {
    await characters.create(makeTestCharacter({ id: "yomi" }));
    await characters.delete("yomi");
    expect(await checkConsent(state, characters, ALICE)).toMatchObject({
      status: "needed",
      localCount: 0,
    });
  });

  it("demande quand le stockage ne se lit pas : on ne sait pas ce qu'il contient", async () => {
    storage.setItem(
      "dnd-character-manager:v1:characters",
      JSON.stringify({ schemaVersion: 99, data: [] }),
    );
    expect(await checkConsent(state, characters, ALICE)).toMatchObject({ status: "needed" });
  });

  it("ne redemande pas à un compte qui a répondu", async () => {
    await characters.create(makeTestCharacter({ id: "yomi" }));
    await state.grantConsent(ALICE);
    expect(await checkConsent(state, characters, ALICE)).toEqual({ status: "granted" });
  });

  it("signale un appareil qui a déjà servi avec un autre compte", async () => {
    await characters.create(makeTestCharacter({ id: "yomi" }));
    await state.grantConsent(ALICE);
    expect(await checkConsent(state, characters, BOB)).toEqual({
      status: "needed",
      localCount: 1,
      otherAccount: true,
    });
  });
});
