// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { UNDATED_AT } from "@/domain/document-clock";
import type { Spell } from "@/domain/spell";
import { LocalStorageCharacterRepository } from "@/repositories/local-storage/local-storage-character-repository";
import { LocalStorageSpellRepository } from "@/repositories/local-storage/local-storage-spell-repository";
import { LocalStorageSyncStateStore } from "@/repositories/local-storage/local-storage-sync-state";
import { makeTestCharacter, makeTestSpell } from "@/test/fixtures";
import { MemoryStorage } from "@/test/memory-storage";
import { PgliteRemoteStore } from "@/test/pglite-remote-store";
import { createSupabaseTestDatabase, type SupabaseTestDatabase } from "@/test/supabase-database";
import { characterSyncKind } from "./character-sync";
import { SPELL_KIND } from "./kinds";
import { parseSpellDocument, spellSyncKind } from "./spell-sync";
import { syncOnce } from "./sync";

// La bibliothèque de sorts entre deux appareils (docs/adr/0079), sur le vrai SQL de la migration.
// Les règles communes à toutes les sortes sont testées dans sync.test.ts.

const ALICE = "11111111-1111-4111-8111-111111111111";
const T1 = "2026-12-15T12:05:00.000Z";
const T2 = "2026-12-15T12:10:00.000Z";

let server: SupabaseTestDatabase;

beforeAll(async () => {
  server = await createSupabaseTestDatabase();
});

afterAll(async () => {
  await server.db.close();
});

beforeEach(async () => {
  await server.db.exec("truncate auth.users cascade");
  await server.db.query("insert into auth.users (id) values ($1)", [ALICE]);
});

function device() {
  const storage = new MemoryStorage();
  let clock = new Date("2026-12-15T12:00:00.000Z");
  const now = () => clock;
  const characters = new LocalStorageCharacterRepository({ storage, now });
  const spells = new LocalStorageSpellRepository({ storage, now });
  const state = new LocalStorageSyncStateStore({ storage });
  return {
    characters,
    spells,
    setClock(iso: string) {
      clock = new Date(iso);
    },
    sync: (onRemoteChange?: (kind: string) => void) =>
      syncOnce({
        userId: ALICE,
        remote: new PgliteRemoteStore(server, ALICE),
        state,
        kinds: [characterSyncKind(characters), spellSyncKind(spells)],
        onRemoteChange,
        now,
      }),
  };
}

const spell = (id: string, overrides: Partial<Spell> = {}) =>
  makeTestSpell({ id, name: id, ...overrides });

async function serverSpells() {
  const { rows } = await server.as<{ id: string; data: Spell; deleted: boolean }>(
    ALICE,
    `select id, data, deleted_at is not null as deleted
     from public.documents where kind = 'spell' order by id`,
  );
  return rows;
}

describe("sorts entre deux appareils", () => {
  it("un personnage reçu sur un appareil neuf y retrouve ses sorts", async () => {
    const a = device();
    const b = device();
    await a.characters.create(makeTestCharacter({ id: "yomi", knownSpellIds: ["soin", "aide"] }));
    await a.spells.upsertMany([spell("soin"), spell("aide")]);
    expect(await a.sync()).toMatchObject({
      pushed: 3,
      byKind: { character: { pushed: 1 }, spell: { pushed: 2 } },
    });

    const onRemoteChange = vi.fn();
    await b.sync(onRemoteChange);
    const yomi = await b.characters.getById("yomi");
    for (const id of yomi?.knownSpellIds ?? []) {
      expect(await b.spells.getById(id)).toMatchObject({ id, description: expect.any(String) });
    }
    expect(yomi?.knownSpellIds).toHaveLength(2);
    expect(onRemoteChange.mock.calls).toEqual([["character"], [SPELL_KIND]]);
  });

  it("un sort modifié par un import, puis supprimé, suit sur l'autre appareil", async () => {
    const a = device();
    const b = device();
    await a.spells.upsertMany([spell("soin")]);
    await a.sync();
    await b.sync();

    b.setClock(T1);
    await b.spells.upsertMany([spell("soin", { description: "Corrigée" })]);
    await b.sync();
    await a.sync();
    expect((await a.spells.getById("soin"))?.description).toBe("Corrigée");

    a.setClock(T2);
    await a.spells.delete("soin");
    await a.sync();
    await b.sync();
    expect(await b.spells.list()).toEqual([]);
    expect(await serverSpells()).toMatchObject([
      { id: "soin", deleted: true, data: { description: "Corrigée" } },
    ]);
  });

  it("une suppression plus ancienne que la version du compte ne l'efface pas (#254)", async () => {
    const a = device();
    const b = device();
    await a.spells.upsertMany([spell("soin"), spell("aide")]);
    await b.spells.upsertMany([spell("soin"), spell("aide")]);
    b.setClock(T1);
    await b.spells.delete("soin");
    await b.spells.delete("aide");
    a.setClock(T2);
    await a.spells.upsertMany([spell("soin", { description: "Modifiée depuis" })]);
    await a.sync();
    await b.sync();
    await a.sync();

    // Ce que l'écran d'accord annonce : supprimé partout, sauf ce que le compte a modifié depuis.
    for (const d of [a, b]) {
      expect((await d.spells.list()).map((s) => [s.id, s.description])).toEqual([
        ["soin", "Modifiée depuis"],
      ]);
    }
  });

  it("réimporter le même fichier sans dates ne renvoie rien", async () => {
    const a = device();
    const file = [spell("soin"), spell("aide")];
    await a.spells.upsertMany(file);
    await a.sync();
    a.setClock(T1);
    await a.spells.upsertMany(file);
    expect(await a.sync()).toMatchObject({ pushed: 0 });
  });
});

describe("sorts sans date (docs/adr/0079)", () => {
  it("part avec la date fixe, que le serveur accepte, sans boucler", async () => {
    const a = device();
    await a.spells.upsertMany([spell("soin")]);
    expect(await a.sync()).toMatchObject({ pushed: 1 });
    expect((await serverSpells())[0]?.data.updatedAt).toBe(UNDATED_AT);
    expect(await a.sync()).toMatchObject({ pushed: 0, applied: 0 });
  });

  it("deux bibliothèques d'avant la synchronisation se rejoignent : la première envoyée gagne", async () => {
    const a = device();
    const b = device();
    await a.spells.upsertMany([spell("commun", { description: "A" }), spell("seul-a")]);
    await b.spells.upsertMany([spell("commun", { description: "B" }), spell("seul-b")]);
    await a.sync();
    await b.sync();
    await a.sync();

    for (const d of [a, b]) {
      expect((await d.spells.list()).map((s) => s.id).sort()).toEqual([
        "commun",
        "seul-a",
        "seul-b",
      ]);
      expect((await d.spells.getById("commun"))?.description).toBe("A");
    }
  });

  it("ne remplace jamais une version datée du compte", async () => {
    const a = device();
    await a.spells.upsertMany([spell("soin", { description: "Datée", updatedAt: T1 })]);
    await a.sync();

    const b = device();
    await b.spells.upsertMany([spell("soin", { description: "Vieux fichier" })]);
    expect(await b.sync()).toMatchObject({ pushed: 0, applied: 1 });
    expect((await b.spells.getById("soin"))?.description).toBe("Datée");
  });
});

describe("parseSpellDocument", () => {
  it("garde les champs inconnus d'un sort daté", () => {
    const received = { ...spell("soin", { updatedAt: T1 }), futureField: 1 };
    expect(parseSpellDocument(received)).toEqual(received);
  });

  it("refuse un sort sans date ou mal formé", () => {
    expect(parseSpellDocument(spell("soin"))).toBeNull();
    expect(parseSpellDocument({ ...spell("soin", { updatedAt: T1 }), level: 12 })).toBeNull();
  });
});
