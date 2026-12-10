import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeTestCharacter } from "@/test/fixtures";
import { MemoryStorage } from "@/test/memory-storage";
import { LocalStorageCharacterRepository } from "./local-storage-character-repository";

describe("LocalStorageCharacterRepository", () => {
  let repository: LocalStorageCharacterRepository;

  beforeEach(() => {
    window.localStorage.clear();
    repository = new LocalStorageCharacterRepository();
  });

  it("starts empty", async () => {
    expect(await repository.list()).toEqual([]);
    expect(await repository.getById("missing")).toBeNull();
  });

  it("creates and lists a character", async () => {
    const character = makeTestCharacter();
    await repository.create(character);
    expect(await repository.list()).toEqual([character]);
    expect(await repository.getById(character.id)).toEqual(character);
  });

  it("rejects creating a character with a duplicate id", async () => {
    await repository.create(makeTestCharacter());
    await expect(repository.create(makeTestCharacter())).rejects.toThrow(/already exists/);
  });

  it("updates a character and bumps updatedAt", async () => {
    const character = makeTestCharacter();
    await repository.create(character);

    const updated = await repository.update(character.id, { ...character, name: "New Name" });

    expect(updated.name).toBe("New Name");
    expect(updated.updatedAt).not.toBe(character.updatedAt);
    expect(await repository.getById(character.id)).toEqual(updated);
  });

  it("rejects updating a character that does not exist", async () => {
    await expect(repository.update("missing", makeTestCharacter())).rejects.toThrow(/not found/);
  });

  it("deletes a character logically: hidden, but kept with its deletion date", async () => {
    const character = makeTestCharacter();
    await repository.create(character);
    await repository.delete(character.id);
    expect(await repository.list()).toEqual([]);
    expect(await repository.getById(character.id)).toBeNull();
    const { documents } = await repository.inspectAll();
    expect(documents).toHaveLength(1);
    expect(documents[0]?.deletedAt).toBeDefined();
    expect(documents[0]?.updatedAt).toBe(documents[0]?.deletedAt);
    expect(documents[0]?.name).toBe(character.name);
  });

  it("does not update, delete again or recreate a deleted character", async () => {
    const character = makeTestCharacter();
    await repository.create(character);
    await repository.delete(character.id);
    const [tombstone] = (await repository.inspectAll()).documents;
    await expect(repository.update(character.id, character)).rejects.toThrow(/not found/);
    await repository.delete(character.id);
    expect((await repository.inspectAll()).documents).toEqual([tombstone]);
    await expect(repository.create(character)).rejects.toThrow(/already exists/);
  });

  it("deleting an unknown id is a no-op", async () => {
    await expect(repository.delete("missing")).resolves.toBeUndefined();
  });

  it("upserts new characters as additions", async () => {
    const result = await repository.upsertMany([
      makeTestCharacter({ id: "a" }),
      makeTestCharacter({ id: "b" }),
    ]);
    expect(result).toEqual({ added: 2, updated: 0, skipped: 0 });
    expect(await repository.list()).toHaveLength(2);
  });

  it("upserting an existing id counts as an update and replaces the record", async () => {
    await repository.upsertMany([makeTestCharacter({ id: "a", level: 3 })]);
    const result = await repository.upsertMany([makeTestCharacter({ id: "a", level: 5 })]);

    expect(result).toEqual({ added: 0, updated: 1, skipped: 0 });
    expect(await repository.getById("a")).toMatchObject({ level: 5 });
  });

  it("migrates characters stored in the original format instead of dropping them", async () => {
    const {
      spellSlotsUsed: _used,
      classResourcesUsed: _res,
      ...current
    } = makeTestCharacter({
      id: "legacy",
      class: "Clerc",
      level: 3,
    });
    window.localStorage.setItem(
      "dnd-character-manager:v1:characters",
      JSON.stringify({
        schemaVersion: 1,
        data: [{ ...current, spellSlots: [{ level: 1, total: 4, used: 1 }] }],
      }),
    );

    const [migrated] = await new LocalStorageCharacterRepository().list();
    expect(migrated).toMatchObject({ id: "legacy", classId: "clerc", spellSlotsUsed: { "1": 1 } });
    expect(
      JSON.parse(window.localStorage.getItem("dnd-character-manager:v1:characters") ?? "{}"),
    ).toMatchObject({ schemaVersion: 6 });
  });

  it("derives subclassId for characters stored in version 2, keeping their choices", async () => {
    const character = makeTestCharacter({
      id: "v2",
      classId: "clerc",
      subclass: "Domaine du Crépuscule",
      features: [{ id: "pool", name: "Canalisation divine", source: "Clerc", description: "" }],
    });
    window.localStorage.setItem(
      "dnd-character-manager:v1:characters",
      JSON.stringify({ schemaVersion: 2, data: [character] }),
    );

    const [migrated] = await new LocalStorageCharacterRepository().list();
    expect(migrated).toEqual({ ...character, subclassId: "crepuscule" });
  });

  describe("dates de modification (docs/adr/0078)", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it("an update made with a clock behind the stored version still comes after it", async () => {
      vi.useFakeTimers({ now: new Date("2026-12-11T12:00:00.000Z") });
      await repository.create(makeTestCharacter({ updatedAt: "2026-12-11T12:05:00.000Z" }));
      const updated = await repository.update("test-character-1", makeTestCharacter());
      expect(updated.updatedAt).toBe("2026-12-11T12:05:00.001Z");
    });

    it("a deletion made with a clock behind the stored version still comes after it", async () => {
      vi.useFakeTimers({ now: new Date("2026-12-11T12:00:00.000Z") });
      await repository.create(makeTestCharacter({ updatedAt: "2026-12-11T12:05:00.000Z" }));
      await repository.delete("test-character-1");
      const [tombstone] = (await repository.inspectAll()).documents;
      expect(tombstone?.deletedAt).toBe("2026-12-11T12:05:00.001Z");
    });
  });

  describe("import (docs/adr/0075, règle d)", () => {
    const NOW = "2026-12-11T12:00:00.000Z";

    beforeEach(() => {
      vi.useFakeTimers({ now: new Date(NOW) });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("an imported character that replaces one counts as a change made now, even if older", async () => {
      await repository.create(
        makeTestCharacter({ id: "a", updatedAt: "2026-12-10T00:00:00.000Z" }),
      );
      const result = await repository.upsertMany([
        makeTestCharacter({ id: "a", name: "Sauvegarde", updatedAt: "2026-12-01T00:00:00.000Z" }),
      ]);
      expect(result).toEqual({ added: 0, updated: 1, skipped: 0 });
      expect(await repository.getById("a")).toMatchObject({ name: "Sauvegarde", updatedAt: NOW });
    });

    it("a new character keeps its date", async () => {
      await repository.upsertMany([
        makeTestCharacter({ id: "a", updatedAt: "2026-12-01T00:00:00.000Z" }),
      ]);
      expect((await repository.getById("a"))?.updatedAt).toBe("2026-12-01T00:00:00.000Z");
    });

    it("an identical character is not rewritten", async () => {
      const character = makeTestCharacter({ id: "a", updatedAt: "2026-12-01T00:00:00.000Z" });
      await repository.create(character);
      const writes = vi.fn();
      repository.onLocalWrite(writes);
      expect(await repository.upsertMany([{ ...character }])).toEqual({
        added: 0,
        updated: 0,
        skipped: 1,
      });
      expect(await repository.getById("a")).toEqual(character);
      expect(writes).not.toHaveBeenCalled();
    });

    it("importing a deleted character restores it, as an addition to the list", async () => {
      const character = makeTestCharacter({ id: "a", updatedAt: "2026-12-01T00:00:00.000Z" });
      await repository.create(character);
      await repository.delete("a");
      expect(await repository.upsertMany([character])).toEqual({
        added: 1,
        updated: 0,
        skipped: 0,
      });
      const restored = await repository.getById("a");
      expect(restored?.deletedAt).toBeUndefined();
      expect(restored?.updatedAt).toBe("2026-12-11T12:00:00.001Z");
    });

    it("an imported character is never stored as deleted", async () => {
      await repository.upsertMany([makeTestCharacter({ id: "a", deletedAt: NOW })]);
      expect(await repository.getById("a")).not.toBeNull();
    });
  });

  describe("synchronisation", () => {
    it("notifies each local write, and not a version received from the server", async () => {
      const writes = vi.fn();
      repository.onLocalWrite(writes);
      await repository.create(makeTestCharacter());
      await repository.update("test-character-1", makeTestCharacter({ name: "B" }));
      await repository.upsertMany([makeTestCharacter({ id: "other" })]);
      await repository.delete("other");
      expect(writes).toHaveBeenCalledTimes(4);

      await repository.applyRemote(makeTestCharacter({ updatedAt: "2099-01-01T00:00:00.000Z" }));
      expect(writes).toHaveBeenCalledTimes(4);
    });

    it("writes a received version as is, updatedAt included", async () => {
      await repository.create(makeTestCharacter({ updatedAt: "2026-12-10T00:00:00.000Z" }));
      const remote = makeTestCharacter({ name: "Serveur", updatedAt: "2026-12-11T00:00:00.000Z" });
      expect(await repository.applyRemote(remote)).toBe(true);
      expect(await repository.getById(remote.id)).toEqual(remote);
    });

    it("keeps the local version when the received one is older", async () => {
      const local = makeTestCharacter({ updatedAt: "2026-12-11T00:00:00.000Z" });
      await repository.create(local);
      const remote = makeTestCharacter({ name: "Ancienne", updatedAt: "2026-12-10T00:00:00.000Z" });
      expect(await repository.applyRemote(remote)).toBe(false);
      expect(await repository.getById(local.id)).toEqual(local);
    });

    it("same date: the server wins when the content differs, nothing changes when it is the same", async () => {
      const local = makeTestCharacter({ name: "Abîmée" });
      await repository.create(local);
      expect(await repository.applyRemote({ ...local })).toBe(false);
      const remote = { ...local, name: "Réparée" };
      expect(await repository.applyRemote(remote)).toBe(true);
      expect(await repository.getById(local.id)).toEqual(remote);
    });

    it("a received deletion hides the character", async () => {
      await repository.create(makeTestCharacter({ updatedAt: "2026-12-10T00:00:00.000Z" }));
      const at = "2026-12-11T00:00:00.000Z";
      await repository.applyRemote(makeTestCharacter({ updatedAt: at, deletedAt: at }));
      expect(await repository.list()).toEqual([]);
    });

    it("adds a character received from the server", async () => {
      const remote = makeTestCharacter({ id: "new" });
      expect(await repository.applyRemote(remote)).toBe(true);
      expect(await repository.list()).toEqual([remote]);
    });

    it("never writes over unreadable stored characters", async () => {
      window.localStorage.setItem(
        "dnd-character-manager:v1:characters",
        JSON.stringify({ schemaVersion: 99, data: [{ id: "future" }] }),
      );
      expect(await repository.inspectAll()).toEqual({ documents: [], readable: false });
      await expect(repository.applyRemote(makeTestCharacter())).rejects.toThrow(/illisible/);
      expect(window.localStorage.getItem("dnd-character-manager:v1:characters")).toContain(
        "future",
      );
    });

    it("uses an injected storage, as another device would", async () => {
      const other = new LocalStorageCharacterRepository({ storage: new MemoryStorage() });
      await other.create(makeTestCharacter());
      expect(await other.list()).toHaveLength(1);
      expect(await repository.list()).toEqual([]);
    });
  });
});
