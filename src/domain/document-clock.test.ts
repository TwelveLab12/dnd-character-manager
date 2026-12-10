import { describe, expect, it } from "vitest";
import { compareUpdatedAt, nextUpdatedAt } from "./document-clock";

const NOW = new Date("2026-12-11T12:00:00.000Z");

describe("nextUpdatedAt", () => {
  it("prend l'heure de l'appareil quand elle est après la version précédente", () => {
    expect(nextUpdatedAt("2026-12-11T11:00:00.000Z", NOW)).toBe("2026-12-11T12:00:00.000Z");
  });

  it("sans version précédente, prend l'heure de l'appareil", () => {
    expect(nextUpdatedAt(undefined, NOW)).toBe("2026-12-11T12:00:00.000Z");
  });

  it("horloge en retard : un millième après la version précédente, jamais avant", () => {
    expect(nextUpdatedAt("2026-12-11T12:05:00.000Z", NOW)).toBe("2026-12-11T12:05:00.001Z");
  });

  it("même instant que la version précédente : un millième après", () => {
    expect(nextUpdatedAt("2026-12-11T12:00:00.000Z", NOW)).toBe("2026-12-11T12:00:00.001Z");
  });

  it("une date précédente illisible est ignorée", () => {
    expect(nextUpdatedAt("pas une date", NOW)).toBe("2026-12-11T12:00:00.000Z");
  });

  it("garde un format comparable d'une écriture à l'autre (ISO, en UTC)", () => {
    expect(nextUpdatedAt("2026-12-11T14:00:00+02:00", NOW)).toBe("2026-12-11T12:00:00.001Z");
  });
});

describe("compareUpdatedAt", () => {
  it("compare les instants, pas les chaînes", () => {
    expect(compareUpdatedAt("2026-12-11T12:00:00.000Z", "2026-12-11T14:00:00+02:00")).toBe(0);
    expect(compareUpdatedAt("2026-12-11T12:00:00.000Z", "2026-12-11T12:00:00.001Z")).toBeLessThan(
      0,
    );
  });
});
