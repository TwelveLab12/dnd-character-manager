import { describe, expect, it } from "vitest";
import { makeTestCharacter } from "@/test/fixtures";
import { characterSchema } from "./character-schema";

describe("characterSchema", () => {
  it("round-trips a valid Character unchanged", () => {
    const character = makeTestCharacter();
    expect(characterSchema.parse(character)).toEqual(character);
  });

  it("keeps unknown fields, at the top level and in nested objects (docs/adr/0075, rule c)", () => {
    const base = makeTestCharacter({
      inventory: [{ id: "rope", name: "Corde", quantity: 1 }],
    });
    const fromNewerVersion = {
      ...base,
      futureField: { nested: true },
      hitPoints: { ...base.hitPoints, futureHitPointField: 3 },
      inventory: [{ ...base.inventory[0], futureItemField: "x" }],
    };
    expect(characterSchema.parse(fromNewerVersion)).toEqual(fromNewerVersion);
  });

  it("accepts a logical deletion date", () => {
    const deleted = makeTestCharacter({ deletedAt: "2026-12-11T00:00:00.000Z" });
    expect(characterSchema.parse(deleted)).toEqual(deleted);
  });

  it("defaults createdAt/updatedAt and the array fields when omitted", () => {
    const {
      createdAt: _createdAt,
      updatedAt: _updatedAt,
      savingThrowProficiencies: _saves,
      inventory: _inventory,
      ...rest
    } = makeTestCharacter();
    const parsed = characterSchema.parse(rest);

    expect(parsed.createdAt).toEqual(expect.any(String));
    expect(parsed.updatedAt).toEqual(expect.any(String));
    expect(parsed.savingThrowProficiencies).toEqual([]);
    expect(parsed.inventory).toEqual([]);
  });

  it("imports a purse, filling missing coins with 0 and rejecting negative or fractional amounts", () => {
    const parsed = characterSchema.parse(
      makeTestCharacter({ currency: { gold: 15, silver: 8 } as never }),
    );
    expect(parsed.currency).toEqual({ platinum: 0, gold: 15, electrum: 0, silver: 8, copper: 0 });
    expect(characterSchema.parse(makeTestCharacter()).currency).toBeUndefined();
    expect(() =>
      characterSchema.parse(makeTestCharacter({ currency: { gold: -1 } as never })),
    ).toThrow();
    expect(() =>
      characterSchema.parse(makeTestCharacter({ currency: { gold: 1.5 } as never })),
    ).toThrow();
  });

  it("rejects a level outside 1-20", () => {
    expect(() => characterSchema.parse(makeTestCharacter({ level: 21 }))).toThrow();
  });

  it("rejects a missing required field", () => {
    const { name: _name, ...rest } = makeTestCharacter();
    expect(() => characterSchema.parse(rest)).toThrow();
  });

  it("accepts a character with spellcasting, inventory and features populated", () => {
    const character = makeTestCharacter({
      spellcasting: { ability: "wisdom", spellSaveDCOverride: 15 },
      classId: "clerc",
      spellSlotsUsed: { "1": 1 },
      classResourcesUsed: { "channel-divinity": 1 },
      inventory: [{ id: "item-1", name: "Rope", quantity: 1 }],
      features: [
        {
          id: "feat-1",
          name: "Channel Divinity",
          source: "Cleric",
          description: "...",
          resourceId: "channel-divinity",
        },
      ],
    });
    expect(characterSchema.parse(character)).toEqual(character);
  });

  it("normalizes a character exported in the legacy format (stored spell slot totals)", () => {
    const {
      spellSlotsUsed: _used,
      classResourcesUsed: _res,
      ...current
    } = makeTestCharacter({
      class: "Clerc",
      level: 3,
    });
    const parsed = characterSchema.parse({
      ...current,
      spellSlots: [{ level: 1, total: 4, used: 2 }],
    });
    expect(parsed).toMatchObject({
      classId: "clerc",
      spellSlotsUsed: { "1": 2 },
      classResourcesUsed: {},
    });
    expect(parsed).not.toHaveProperty("spellSlots");
  });
});
