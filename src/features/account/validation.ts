import { z } from "zod";

/** Longueur du code reçu par e-mail : `otp_length` de supabase/config.toml et du projet hébergé. */
export const CODE_LENGTH = 6;

const emailSchema = z.email();

export type ValidationResult = { ok: true; value: string } | { ok: false; message: string };

/**
 * L'adresse saisie, sans espaces autour. Supabase ne la refuse pas lui-même : pour une adresse mal
 * formée, il répond comme pour une adresse sans compte (vérifié sur la base locale le 10/12/2026).
 */
export function validateEmail(input: string): ValidationResult {
  const value = input.trim();
  if (!value) return { ok: false, message: "Saisissez votre adresse e-mail." };
  if (!emailSchema.safeParse(value).success) {
    return {
      ok: false,
      message: "Cette adresse e-mail n'est pas valide. Exemple : nom@exemple.fr.",
    };
  }
  return { ok: true, value };
}

/** Le code saisi ou collé, sans les espaces ni les tirets qu'on y met pour le lire. */
export function validateCode(input: string): ValidationResult {
  const value = input.replace(/[\s-]/g, "");
  if (!value) return { ok: false, message: "Saisissez le code reçu par e-mail." };
  if (!new RegExp(`^\\d{${CODE_LENGTH}}$`).test(value)) {
    return { ok: false, message: `Le code compte ${CODE_LENGTH} chiffres.` };
  }
  return { ok: true, value };
}
