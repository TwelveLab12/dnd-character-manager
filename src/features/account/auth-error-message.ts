import { AuthError } from "@/lib/auth/auth-service";

function seconds(count: number): string {
  return count > 1 ? `${count} secondes` : "1 seconde";
}

/**
 * Vrai quand c'est la saisie qui est en cause (adresse ou code refusé) : le champ est alors marqué
 * invalide. Un échec du réseau ou du service n'en dit rien (RGAA 11.10, WCAG 3.3.1).
 */
export function isInputError(error: unknown): boolean {
  return (
    error instanceof AuthError && (error.code === "invalid-email" || error.code === "invalid-code")
  );
}

/** Ce que l'écran dit d'un échec de connexion, en clair, avec ce qu'il reste à faire. */
export function authErrorMessage(error: unknown): string {
  const code = error instanceof AuthError ? error.code : "unknown";
  switch (code) {
    case "invalid-email":
      return "Cette adresse e-mail n'est pas valide. Exemple : nom@exemple.fr.";
    case "invalid-code":
      return "Ce code est incorrect ou a expiré. Vérifiez-le, ou demandez un nouveau code.";
    case "cooldown": {
      const wait = error instanceof AuthError ? error.retryAfterSeconds : undefined;
      return wait
        ? `Un code vient déjà d'être envoyé à cette adresse. Vous pourrez en demander un autre dans ${seconds(wait)}.`
        : "Un code vient déjà d'être envoyé à cette adresse. Patientez un instant avant d'en demander un autre.";
    }
    case "rate-limited":
      return "Trop d'e-mails ont été demandés pour le moment. Réessayez plus tard.";
    case "offline":
      return "Pas de connexion à Internet. Le compte demande le réseau ; vos personnages et vos sorts restent disponibles sur cet appareil.";
    default:
      return "La demande n'a pas abouti. Réessayez dans un instant.";
  }
}
