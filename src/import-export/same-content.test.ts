import { describe, expect, it } from "vitest";
import { makeTestSpell } from "@/test/fixtures";
import { sameContent } from "./same-content";

describe("sameContent (docs/adr/0079)", () => {
  it("ignores the synchronisation dates, present or not", () => {
    const at = "2026-12-10T00:00:00.000Z";
    expect(sameContent(makeTestSpell(), makeTestSpell({ updatedAt: at }))).toBe(true);
    expect(sameContent(makeTestSpell({ updatedAt: at, deletedAt: at }), makeTestSpell())).toBe(
      true,
    );
  });

  it("sees any other difference, unknown fields included", () => {
    expect(sameContent(makeTestSpell(), makeTestSpell({ level: 9 }))).toBe(false);
    const withUnknownField = { ...makeTestSpell(), futureField: 1 };
    expect(sameContent(makeTestSpell(), withUnknownField)).toBe(false);
  });
});
