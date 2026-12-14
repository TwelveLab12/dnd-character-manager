import { describe, expect, it } from "vitest";
import { AuthError } from "@/lib/auth/auth-service";
import { authErrorMessage } from "./auth-error-message";

describe("authErrorMessage", () => {
  it("dit combien de temps attendre avant un nouveau code", () => {
    expect(
      authErrorMessage(new AuthError("cooldown", "wait", { retryAfterSeconds: 42 })),
    ).toContain("dans 42 secondes");
    expect(authErrorMessage(new AuthError("cooldown", "wait", { retryAfterSeconds: 1 }))).toContain(
      "dans 1 seconde.",
    );
  });

  it("propose quoi faire d'un code refusé", () => {
    expect(authErrorMessage(new AuthError("invalid-code", "bad"))).toBe(
      "Ce code est incorrect ou a expiré. Vérifiez-le, ou demandez un nouveau code.",
    );
  });

  it("rassure hors ligne : les personnages et les sorts restent sur l'appareil", () => {
    expect(authErrorMessage(new AuthError("offline", "net"))).toContain(
      "vos personnages et vos sorts restent disponibles sur cet appareil",
    );
  });

  it("donne un message générique pour une erreur inattendue", () => {
    expect(authErrorMessage(new Error("boom"))).toBe(
      "La demande n'a pas abouti. Réessayez dans un instant.",
    );
  });
});
