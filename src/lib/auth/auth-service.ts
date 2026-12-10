// Frontière d'authentification (docs/adr/0075, règle 5) : le reste du code ne connaît ni Supabase
// ni `supabase.auth`, seulement cette interface. Elle rend le fournisseur remplaçable et laisse
// tester sans réseau.

export interface AuthUser {
  id: string;
  /** Adresse du compte ; `null` pour un fournisseur qui n'en donnerait pas. */
  email: string | null;
}

export interface AuthSession {
  user: AuthUser;
}

export type AuthErrorCode =
  /** L'adresse saisie n'est pas acceptée. */
  | "invalid-email"
  /**
   * Code faux, expiré ou déjà utilisé. Volontairement indistinct, comme le fournisseur : une
   * adresse sans compte donne la même erreur.
   */
  | "invalid-code"
  /** Un code vient d'être demandé pour cette adresse : délai à respecter (`retryAfterSeconds`). */
  | "cooldown"
  /** Limite d'envoi d'e-mails du projet, ou de requêtes de l'adresse IP : réessayer bien plus tard. */
  | "rate-limited"
  /** Pas de réseau, ou le fournisseur est injoignable. */
  | "offline"
  | "unknown";

/** Ce que le lien reçu par e-mail a produit à l'ouverture de la page (`linkResult`). */
export type LinkResult =
  /** Lien expiré, déjà utilisé ou invalide. */
  | "link-expired"
  /** Toute autre erreur renvoyée par le fournisseur dans l'adresse. */
  | "link-failed";

export class AuthError extends Error {
  readonly code: AuthErrorCode;
  /** Pour `cooldown` : secondes à attendre avant de redemander un code. */
  readonly retryAfterSeconds: number | undefined;

  constructor(
    code: AuthErrorCode,
    message: string,
    options?: { cause?: unknown; retryAfterSeconds?: number },
  ) {
    super(message, options);
    this.name = "AuthError";
    this.code = code;
    this.retryAfterSeconds = options?.retryAfterSeconds;
  }
}

export interface AuthService {
  /**
   * La session en cours, lue du stockage de l'appareil. Un jeton expiré hors ligne ne déconnecte
   * pas : il suspendra seulement la synchronisation.
   */
  getSession(): Promise<AuthSession | null>;
  /** Prévient à chaque changement de session (connexion, déconnexion, expiration). */
  onChange(listener: (session: AuthSession | null) => void): () => void;
  /**
   * Envoie un e-mail qui porte un code à 6 chiffres et un lien de connexion (docs/adr/0077). Ne crée
   * jamais de compte, et réussit de la même façon pour une adresse sans compte : l'interface ne dit
   * pas quelles adresses ont un compte.
   */
  requestCode(email: string): Promise<void>;
  /** Ouvre la session avec le code reçu. La session arrive aussi par `onChange`. */
  verifyCode(email: string, code: string): Promise<void>;
  /**
   * Le résultat du lien ouvert pour arriver sur cette page, ou `null`. Le fournisseur efface
   * l'adresse du lien dès qu'il l'a traitée : elle est lue à la création du service. Lecture sans
   * effet de bord (React peut rendre deux fois) ; `dismissLinkResult` l'oublie.
   */
  linkResult(): LinkResult | null;
  /** Oublie le résultat du lien, une fois que la personne est passée à autre chose. */
  dismissLinkResult(): void;
  /** Ferme la session de cet appareil seulement. */
  signOut(): Promise<void>;
}
