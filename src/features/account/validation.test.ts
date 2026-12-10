import { describe, expect, it } from "vitest";
import { validateCode, validateEmail } from "./validation";

describe("validateEmail", () => {
  it("garde l'adresse sans les espaces autour", () => {
    expect(validateEmail("  joueur@example.com ")).toEqual({
      ok: true,
      value: "joueur@example.com",
    });
  });

  it("demande une adresse quand le champ est vide", () => {
    expect(validateEmail("   ")).toEqual({ ok: false, message: "Saisissez votre adresse e-mail." });
  });

  it("refuse une adresse mal formée, que Supabase prendrait pour une adresse sans compte", () => {
    const result = validateEmail("pas-une-adresse");
    expect(result.ok).toBe(false);
    expect(result).toMatchObject({ message: expect.stringContaining("nom@exemple.fr") });
  });
});

describe("validateCode", () => {
  it("accepte un code collé avec des espaces ou un tiret", () => {
    expect(validateCode(" 123 456 ")).toEqual({ ok: true, value: "123456" });
    expect(validateCode("123-456")).toEqual({ ok: true, value: "123456" });
  });

  it("demande le code quand le champ est vide", () => {
    expect(validateCode("")).toEqual({ ok: false, message: "Saisissez le code reçu par e-mail." });
  });

  it("exige 6 chiffres", () => {
    expect(validateCode("12345")).toEqual({ ok: false, message: "Le code compte 6 chiffres." });
    expect(validateCode("12345a")).toEqual({ ok: false, message: "Le code compte 6 chiffres." });
  });
});
