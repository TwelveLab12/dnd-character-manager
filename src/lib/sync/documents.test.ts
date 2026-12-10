import { describe, expect, it } from "vitest";
import { remoteVersionWins } from "./documents";

const doc = (updatedAt: string, name = "Yomi") => ({ id: "yomi", name, updatedAt });

describe("remoteVersionWins (docs/adr/0075, règles b et c)", () => {
  it("une version que l'appareil n'a pas gagne", () => {
    expect(remoteVersionWins(undefined, doc("2026-12-11T12:00:00.000Z"))).toBe(true);
  });

  it("la plus récente gagne", () => {
    const older = doc("2026-12-11T12:00:00.000Z");
    const newer = doc("2026-12-11T12:00:00.001Z", "Plus récente");
    expect(remoteVersionWins(older, newer)).toBe(true);
    expect(remoteVersionWins(newer, older)).toBe(false);
  });

  it("à date égale, le serveur gagne si le contenu diffère, sinon rien ne change", () => {
    const local = doc("2026-12-11T12:00:00.000Z", "Abîmée");
    expect(remoteVersionWins(local, doc("2026-12-11T12:00:00.000Z", "Serveur"))).toBe(true);
    expect(remoteVersionWins(local, { ...local })).toBe(false);
  });

  it("même instant écrit autrement : même date, et le serveur fait foi", () => {
    const local = doc("2026-12-11T12:00:00.000Z");
    expect(remoteVersionWins(local, { ...local, updatedAt: "2026-12-11T14:00:00+02:00" })).toBe(
      true,
    );
  });
});
