import type { Session } from "@supabase/supabase-js";
import type { AppSupabaseClient } from "@/lib/supabase/client";
import { AuthError, type AuthService, type AuthSession, type LinkResult } from "./auth-service";

/** La partie du client que le service utilise : un faux client suffit aux tests. */
export type AuthClient = Pick<AppSupabaseClient, "auth">;

function toSession(session: Session | null): AuthSession | null {
  if (!session) return null;
  return { user: { id: session.user.id, email: session.user.email ?? null } };
}

interface ProviderError {
  name?: string;
  message: string;
  status?: number;
  code?: string;
}

// Réponses de Supabase pour une adresse sans compte, puisque l'application n'en crée jamais
// (`shouldCreateUser: false`) : 422 `otp_disabled`, « Signups not allowed for otp », vérifié sur
// la base locale le 10/12/2026. `signup_disabled` si le fournisseur change de code.
const NO_ACCOUNT_CODES = new Set(["otp_disabled", "signup_disabled"]);

/** Traduit une erreur de Supabase en erreur de l'application : le reste du code ne lit pas les leurs. */
export function toAuthError(error: ProviderError): AuthError {
  const code = error.code ?? "";
  if (error.name === "AuthRetryableFetchError" || /failed to fetch|network/i.test(error.message)) {
    return new AuthError("offline", error.message, { cause: error });
  }
  // « For security purposes, you can only request this after 56 seconds » : délai par adresse, à
  // ne pas confondre avec la limite d'envoi du projet (même code, sans durée). Le message peut dire
  // « after 0 seconds » : on attend au moins une seconde.
  const wait = /after (\d+) seconds?/i.exec(error.message);
  if (wait?.[1] && (error.status === 429 || code.includes("rate_limit"))) {
    return new AuthError("cooldown", error.message, {
      cause: error,
      retryAfterSeconds: Math.max(1, Number(wait[1])),
    });
  }
  if (error.status === 429 || code.includes("rate_limit")) {
    return new AuthError("rate-limited", error.message, { cause: error });
  }
  // Code faux, expiré ou déjà utilisé, et adresse sans compte : 403 `otp_expired`, « Token has
  // expired or is invalid » (vérifié sur la base locale le 10/12/2026).
  if (code === "otp_expired") {
    return new AuthError("invalid-code", error.message, { cause: error });
  }
  if (code === "email_address_invalid" || /invalid.*email|email.*invalid/i.test(error.message)) {
    return new AuthError("invalid-email", error.message, { cause: error });
  }
  return new AuthError("unknown", error.message, { cause: error });
}

/**
 * Ce que l'adresse de la page dit du lien qui vient de l'ouvrir. En mode implicit, Supabase place
 * le résultat dans le fragment (`#access_token=…`, ou `#error=…&error_code=otp_expired`), puis
 * l'efface. Une session réussie arrive par `onChange` : seules les erreurs sont lues ici.
 */
export function readLinkResult(location: Pick<Location, "hash" | "search">): LinkResult | null {
  const params = new URLSearchParams(location.hash.replace(/^#/, "") || location.search);
  if (params.get("error_code") === "otp_expired") return "link-expired";
  if (params.get("error") || params.get("error_code")) return "link-failed";
  return null;
}

function assertOnline(): void {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw new AuthError("offline", "Hors ligne : le compte demande du réseau.");
  }
}

/** Supabase Auth, sous l'identité du client du navigateur (docs/adr/0075 et 0077). */
export class SupabaseAuthService implements AuthService {
  private readonly client: AuthClient;
  private readonly redirectTo: () => string;
  private pendingLinkResult: LinkResult | null;

  /**
   * `redirectTo` : où le lien reçu par e-mail ramène (adresse autorisée dans Supabase).
   * `linkResult` : lu dans l'adresse avant que le client ne la traite et ne l'efface.
   */
  constructor(client: AuthClient, redirectTo: () => string, linkResult: LinkResult | null = null) {
    this.client = client;
    this.redirectTo = redirectTo;
    this.pendingLinkResult = linkResult;
  }

  async getSession(): Promise<AuthSession | null> {
    const { data, error } = await this.client.auth.getSession();
    if (error) throw toAuthError(error);
    return toSession(data.session);
  }

  onChange(listener: (session: AuthSession | null) => void): () => void {
    // Rien d'asynchrone vers Supabase dans ce rappel : supabase-js s'y bloquerait.
    const { data } = this.client.auth.onAuthStateChange((_event, session) =>
      listener(toSession(session)),
    );
    return () => data.subscription.unsubscribe();
  }

  async requestCode(email: string): Promise<void> {
    assertOnline();
    const { error } = await this.client.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: this.redirectTo(), shouldCreateUser: false },
    });
    if (error && !NO_ACCOUNT_CODES.has(error.code ?? "")) throw toAuthError(error);
  }

  async verifyCode(email: string, code: string): Promise<void> {
    assertOnline();
    const { error } = await this.client.auth.verifyOtp({ email, token: code, type: "email" });
    if (error) throw toAuthError(error);
  }

  linkResult(): LinkResult | null {
    return this.pendingLinkResult;
  }

  dismissLinkResult(): void {
    this.pendingLinkResult = null;
  }

  async signOut(): Promise<void> {
    // `local` : seule cette session se ferme, les autres appareils restent connectés.
    const { error } = await this.client.auth.signOut({ scope: "local" });
    if (error) throw toAuthError(error);
  }
}
