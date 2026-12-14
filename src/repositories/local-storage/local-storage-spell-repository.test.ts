import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UNDATED_AT } from "@/domain/document-clock";
import { makeTestSpell } from "@/test/fixtures";
import { MemoryStorage } from "@/test/memory-storage";
import { LocalStorageSpellRepository } from "./local-storage-spell-repository";

const KEY = "dnd-character-manager:v1:spells";

describe("LocalStorageSpellRepository", () => {
  let repository: LocalStorageSpellRepository;

  beforeEach(() => {
    window.localStorage.clear();
    repository = new LocalStorageSpellRepository();
  });

  it("upserts new spells as additions", async () => {
    const result = await repository.upsertMany([
      makeTestSpell({ id: "fireball" }),
      makeTestSpell({ id: "shield" }),
    ]);
    expect(result).toEqual({ added: 2, updated: 0, skipped: 0 });
    expect(await repository.list()).toHaveLength(2);
  });

  it("upserting an existing id counts as an update and replaces the record", async () => {
    await repository.upsertMany([makeTestSpell({ id: "fireball", level: 3 })]);
    const result = await repository.upsertMany([makeTestSpell({ id: "fireball", level: 5 })]);

    expect(result).toEqual({ added: 0, updated: 1, skipped: 0 });
    expect(await repository.getById("fireball")).toMatchObject({ level: 5 });
  });

  it("deletes a spell logically: hidden, but kept with its deletion date", async () => {
    await repository.upsertMany([makeTestSpell({ id: "fireball" })]);
    await repository.delete("fireball");

    expect(await repository.getById("fireball")).toBeNull();
    expect(await repository.list()).toEqual([]);
    const [tombstone] = (await repository.inspectAll()).documents;
    expect(tombstone).toMatchObject({ id: "fireball", name: "Test Spell" });
    expect(tombstone?.deletedAt).toBeDefined();
    expect(tombstone?.updatedAt).toBe(tombstone?.deletedAt);
  });

  it("reads a library stored before spells had a date, without rewriting it", async () => {
    const stored = JSON.stringify({ schemaVersion: 1, data: [makeTestSpell({ id: "fireball" })] });
    window.localStorage.setItem(KEY, stored);

    expect(await repository.list()).toEqual([makeTestSpell({ id: "fireball" })]);
    // Le moteur, lui, voit une date : la même sur tous les appareils.
    expect((await repository.inspectAll()).documents).toEqual([
      makeTestSpell({ id: "fireball", updatedAt: UNDATED_AT }),
    ]);
    expect(window.localStorage.getItem(KEY)).toBe(stored);
  });

  describe("import (docs/adr/0075, règle d, et 0079)", () => {
    const NOW = "2026-12-15T12:00:00.000Z";

    beforeEach(() => {
      vi.useFakeTimers({ now: new Date(NOW) });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("a spell that replaces one is dated now, even when neither had a date", async () => {
      await repository.upsertMany([makeTestSpell({ id: "fireball", level: 3 })]);
      await repository.upsertMany([makeTestSpell({ id: "fireball", level: 5 })]);
      expect((await repository.getById("fireball"))?.updatedAt).toBe(NOW);
    });

    it("a new spell keeps its date, or its lack of date", async () => {
      await repository.upsertMany([
        makeTestSpell({ id: "dated", updatedAt: "2026-12-01T00:00:00.000Z" }),
        makeTestSpell({ id: "undated" }),
      ]);
      expect((await repository.getById("dated"))?.updatedAt).toBe("2026-12-01T00:00:00.000Z");
      expect((await repository.getById("undated"))?.updatedAt).toBeUndefined();
    });

    it("importing the same undated file again rewrites nothing, whatever the stored dates", async () => {
      await repository.applyRemote({
        ...makeTestSpell({ id: "fireball" }),
        updatedAt: "2026-12-10T00:00:00.000Z",
      });
      const writes = vi.fn();
      repository.onLocalWrite(writes);

      expect(await repository.upsertMany([makeTestSpell({ id: "fireball" })])).toEqual({
        added: 0,
        updated: 0,
        skipped: 1,
      });
      expect((await repository.getById("fireball"))?.updatedAt).toBe("2026-12-10T00:00:00.000Z");
      expect(writes).not.toHaveBeenCalled();
    });

    it("importing a deleted spell restores it, dated after its deletion", async () => {
      await repository.upsertMany([makeTestSpell({ id: "fireball" })]);
      await repository.delete("fireball");
      expect(await repository.upsertMany([makeTestSpell({ id: "fireball" })])).toEqual({
        added: 1,
        updated: 0,
        skipped: 0,
      });
      const restored = await repository.getById("fireball");
      expect(restored?.deletedAt).toBeUndefined();
      expect(restored?.updatedAt).toBe("2026-12-15T12:00:00.001Z");
    });
  });

  describe("synchronisation", () => {
    it("notifies each local write, and not a version received from the server", async () => {
      const writes = vi.fn();
      repository.onLocalWrite(writes);
      await repository.upsertMany([makeTestSpell({ id: "fireball" })]);
      await repository.delete("fireball");
      expect(writes).toHaveBeenCalledTimes(2);

      await repository.applyRemote({
        ...makeTestSpell({ id: "shield" }),
        updatedAt: "2026-12-10T00:00:00.000Z",
      });
      expect(writes).toHaveBeenCalledTimes(2);
    });

    it("a dated version received from the server replaces an undated one", async () => {
      await repository.upsertMany([makeTestSpell({ id: "fireball", description: "Appareil" })]);
      const remote = {
        ...makeTestSpell({ id: "fireball", description: "Serveur" }),
        updatedAt: "2026-12-10T00:00:00.000Z",
      };
      expect(await repository.applyRemote(remote)).toBe(true);
      expect(await repository.getById("fireball")).toEqual(remote);
    });

    it("two undated copies: nothing changes when identical, the server wins otherwise", async () => {
      await repository.upsertMany([makeTestSpell({ id: "fireball", description: "Appareil" })]);
      const local = { ...makeTestSpell({ id: "fireball" }), updatedAt: UNDATED_AT };
      expect(await repository.applyRemote({ ...local, description: "Appareil" })).toBe(false);
      expect(await repository.applyRemote({ ...local, description: "Serveur" })).toBe(true);
      expect((await repository.getById("fireball"))?.description).toBe("Serveur");
    });

    it("never writes over an unreadable library", async () => {
      window.localStorage.setItem(KEY, JSON.stringify({ schemaVersion: 99, data: [] }));
      expect(await repository.inspectAll()).toEqual({ documents: [], readable: false });
      await expect(
        repository.applyRemote({ ...makeTestSpell(), updatedAt: UNDATED_AT }),
      ).rejects.toThrow(/sorts illisible/);
    });

    it("uses an injected storage, as another device would", async () => {
      const other = new LocalStorageSpellRepository({ storage: new MemoryStorage() });
      await other.upsertMany([makeTestSpell()]);
      expect(await other.list()).toHaveLength(1);
      expect(await repository.list()).toEqual([]);
    });
  });
});
