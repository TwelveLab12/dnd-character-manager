import {
  AuthError,
  type AuthService,
  type AuthSession,
  type LinkResult,
} from "@/lib/auth/auth-service";

type Method = "requestCode" | "verifyCode" | "signOut";

/**
 * Service d'authentification en mémoire pour tester l'interface sans réseau ni Supabase. Une
 * adresse connue (`accounts`) se connecte avec `VALID_CODE` ; toute autre combinaison donne
 * `invalid-code`, comme le fournisseur.
 */
export class FakeAuthService implements AuthService {
  static readonly VALID_CODE = "123456";

  readonly requests: string[] = [];
  private session: AuthSession | null;
  private readonly accounts: Set<string>;
  private readonly listeners = new Set<(session: AuthSession | null) => void>();
  private readonly failures = new Map<Method, AuthError>();
  private readonly holds = new Map<Method, Promise<void>>();
  private pendingLinkResult: LinkResult | null;

  constructor(
    options: {
      accounts?: string[];
      session?: AuthSession | null;
      linkResult?: LinkResult | null;
    } = {},
  ) {
    this.accounts = new Set(options.accounts ?? []);
    this.session = options.session ?? null;
    this.pendingLinkResult = options.linkResult ?? null;
  }

  /** La prochaine fois que `method` est appelée, elle échoue avec `error`. */
  failNext(method: Method, error: AuthError): void {
    this.failures.set(method, error);
  }

  /** Le prochain appel de `method` attend `release()` : pour observer l'état d'attente. */
  hold(method: Method): () => void {
    let release = () => {};
    this.holds.set(
      method,
      new Promise<void>((resolve) => {
        release = resolve;
      }),
    );
    return () => release();
  }

  private async waitIfHeld(method: Method): Promise<void> {
    const held = this.holds.get(method);
    if (!held) return;
    this.holds.delete(method);
    await held;
  }

  private takeFailure(method: Method): void {
    const error = this.failures.get(method);
    if (error) {
      this.failures.delete(method);
      throw error;
    }
  }

  private setSession(session: AuthSession | null): void {
    this.session = session;
    for (const listener of this.listeners) listener(session);
  }

  async getSession(): Promise<AuthSession | null> {
    return this.session;
  }

  onChange(listener: (session: AuthSession | null) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async requestCode(email: string): Promise<void> {
    await this.waitIfHeld("requestCode");
    this.takeFailure("requestCode");
    this.requests.push(email);
  }

  async verifyCode(email: string, code: string): Promise<void> {
    await this.waitIfHeld("verifyCode");
    this.takeFailure("verifyCode");
    if (!this.accounts.has(email) || code !== FakeAuthService.VALID_CODE) {
      throw new AuthError("invalid-code", "Token has expired or is invalid");
    }
    this.setSession({ user: { id: `user-${email}`, email } });
  }

  linkResult(): LinkResult | null {
    return this.pendingLinkResult;
  }

  dismissLinkResult(): void {
    this.pendingLinkResult = null;
  }

  async signOut(): Promise<void> {
    await this.waitIfHeld("signOut");
    this.takeFailure("signOut");
    this.setSession(null);
  }
}
