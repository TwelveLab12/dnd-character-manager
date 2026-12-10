import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthError } from "./auth-service";
import {
  readLinkResult,
  SupabaseAuthService,
  toAuthError,
  type AuthClient,
} from "./supabase-auth-service";

const REDIRECT = "https://dnd.example/account";

// Erreurs telles que Supabase Auth les renvoie (relevées sur la base locale le 10/12/2026).
const NO_ACCOUNT = {
  name: "AuthApiError",
  status: 422,
  code: "otp_disabled",
  message: "Signups not allowed for otp",
};
const WRONG_CODE = {
  name: "AuthApiError",
  status: 403,
  code: "otp_expired",
  message: "Token has expired or is invalid",
};
const COOLDOWN = {
  name: "AuthApiError",
  status: 429,
  code: "over_email_send_rate_limit",
  message: "For security purposes, you can only request this after 56 seconds.",
};

function fakeClient(overrides: Partial<Record<string, unknown>> = {}) {
  const unsubscribe = vi.fn();
  let listener: ((event: string, session: unknown) => void) | undefined;
  const auth = {
    getSession: vi.fn(async () => ({ data: { session: null }, error: null })),
    onAuthStateChange: vi.fn((callback: (event: string, session: unknown) => void) => {
      listener = callback;
      return { data: { subscription: { unsubscribe } } };
    }),
    signInWithOtp: vi.fn(async () => ({ data: {}, error: null })),
    verifyOtp: vi.fn(async () => ({ data: {}, error: null })),
    signOut: vi.fn(async () => ({ error: null })),
    ...overrides,
  };
  return {
    client: { auth } as unknown as AuthClient,
    auth,
    unsubscribe,
    emit: (session: unknown) => listener?.("SIGNED_IN", session),
  };
}

function service(client: AuthClient) {
  return new SupabaseAuthService(client, () => REDIRECT);
}

async function rejection(promise: Promise<unknown>): Promise<AuthError> {
  const error = await promise.then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(AuthError);
  return error as AuthError;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("toAuthError", () => {
  it("reconnaît l'absence de réseau", () => {
    expect(toAuthError({ name: "AuthRetryableFetchError", message: "Failed to fetch" }).code).toBe(
      "offline",
    );
    expect(toAuthError({ message: "NetworkError when attempting to fetch resource." }).code).toBe(
      "offline",
    );
  });

  it("distingue le délai par adresse, avec sa durée, de la limite d'envoi du projet", () => {
    const cooldown = toAuthError(COOLDOWN);
    expect(cooldown.code).toBe("cooldown");
    expect(cooldown.retryAfterSeconds).toBe(56);

    const limit = toAuthError({
      status: 429,
      code: "over_email_send_rate_limit",
      message: "Email rate limit exceeded",
    });
    expect(limit.code).toBe("rate-limited");
    expect(limit.retryAfterSeconds).toBeUndefined();
  });

  it("attend au moins une seconde quand Supabase annonce « after 0 seconds »", () => {
    const error = toAuthError({
      ...COOLDOWN,
      message: "you can only request this after 0 seconds.",
    });
    expect(error.retryAfterSeconds).toBe(1);
  });

  it("traduit un code faux, expiré ou déjà utilisé", () => {
    expect(toAuthError(WRONG_CODE).code).toBe("invalid-code");
  });

  it("reconnaît une adresse refusée, et garde l'erreur d'origine en cause", () => {
    const error = toAuthError({
      status: 400,
      code: "email_address_invalid",
      message: "Email address is invalid",
    });
    expect(error.code).toBe("invalid-email");
    expect(error.cause).toMatchObject({ code: "email_address_invalid" });
  });

  it("range le reste en erreur inconnue", () => {
    expect(toAuthError({ status: 500, message: "Error sending magic link email" }).code).toBe(
      "unknown",
    );
  });
});

describe("readLinkResult", () => {
  it("signale un lien expiré ou déjà utilisé", () => {
    expect(
      readLinkResult({
        hash: "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid",
        search: "",
      }),
    ).toBe("link-expired");
  });

  it("signale toute autre erreur renvoyée dans l'adresse", () => {
    expect(readLinkResult({ hash: "", search: "?error=server_error" })).toBe("link-failed");
  });

  it("ne dit rien d'un lien réussi, dont la session arrive par onChange", () => {
    expect(readLinkResult({ hash: "#access_token=abc&type=magiclink", search: "" })).toBeNull();
    expect(readLinkResult({ hash: "", search: "" })).toBeNull();
  });
});

describe("SupabaseAuthService", () => {
  it("demande un code sans jamais créer de compte, avec le retour vers la page compte", async () => {
    const { client, auth } = fakeClient();
    await service(client).requestCode("joueur@example.com");
    expect(auth.signInWithOtp).toHaveBeenCalledWith({
      email: "joueur@example.com",
      options: { emailRedirectTo: REDIRECT, shouldCreateUser: false },
    });
  });

  it("réussit de la même façon pour une adresse sans compte", async () => {
    const { client } = fakeClient({
      signInWithOtp: vi.fn(async () => ({ data: {}, error: NO_ACCOUNT })),
    });
    await expect(service(client).requestCode("inconnu@example.com")).resolves.toBeUndefined();
  });

  it("transmet le délai à respecter avant un nouveau code", async () => {
    const { client } = fakeClient({
      signInWithOtp: vi.fn(async () => ({ data: {}, error: COOLDOWN })),
    });
    const error = await rejection(service(client).requestCode("joueur@example.com"));
    expect(error.code).toBe("cooldown");
    expect(error.retryAfterSeconds).toBe(56);
  });

  it("dit hors ligne avant d'appeler le fournisseur", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    const { client, auth } = fakeClient();
    const error = await rejection(service(client).requestCode("joueur@example.com"));
    expect(error.code).toBe("offline");
    expect(auth.signInWithOtp).not.toHaveBeenCalled();
  });

  it("vérifie le code reçu par e-mail", async () => {
    const { client, auth } = fakeClient();
    await service(client).verifyCode("joueur@example.com", "123456");
    expect(auth.verifyOtp).toHaveBeenCalledWith({
      email: "joueur@example.com",
      token: "123456",
      type: "email",
    });
  });

  it("refuse un code faux", async () => {
    const { client } = fakeClient({
      verifyOtp: vi.fn(async () => ({ data: {}, error: WRONG_CODE })),
    });
    const error = await rejection(service(client).verifyCode("joueur@example.com", "000000"));
    expect(error.code).toBe("invalid-code");
  });

  it("lit la session de l'appareil et ne garde que l'identité utile", async () => {
    const session = { user: { id: "u1", email: "joueur@example.com", user_metadata: {} } };
    const { client } = fakeClient({
      getSession: vi.fn(async () => ({ data: { session }, error: null })),
    });
    await expect(service(client).getSession()).resolves.toEqual({
      user: { id: "u1", email: "joueur@example.com" },
    });
  });

  it("prévient des changements de session, jusqu'au désabonnement", () => {
    const { client, emit, unsubscribe } = fakeClient();
    const listener = vi.fn();
    const stop = service(client).onChange(listener);
    emit({ user: { id: "u1", email: null } });
    emit(null);
    expect(listener.mock.calls).toEqual([[{ user: { id: "u1", email: null } }], [null]]);
    stop();
    expect(unsubscribe).toHaveBeenCalled();
  });

  it("ne ferme que la session de cet appareil", async () => {
    const { client, auth } = fakeClient();
    await service(client).signOut();
    expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("garde le résultat du lien, sans effet de bord, jusqu'à ce qu'on l'oublie", () => {
    const { client } = fakeClient();
    const auth = new SupabaseAuthService(client, () => REDIRECT, "link-expired");
    expect(auth.linkResult()).toBe("link-expired");
    expect(auth.linkResult()).toBe("link-expired");
    auth.dismissLinkResult();
    expect(auth.linkResult()).toBeNull();
  });
});
