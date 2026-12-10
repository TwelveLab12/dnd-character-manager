import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getPublicSupabaseConfig,
  isSupabaseConfigured,
  parsePublicSupabaseConfig,
} from "./public-env";

const URL = "http://127.0.0.1:54331";
const KEY = "sb_publishable_test";

describe("parsePublicSupabaseConfig", () => {
  it("renvoie null sans aucune des deux valeurs : l'application reste locale", () => {
    expect(parsePublicSupabaseConfig(undefined, undefined)).toBeNull();
    expect(parsePublicSupabaseConfig("", "")).toBeNull();
  });

  it("renvoie l'URL et la clé quand les deux sont là", () => {
    expect(parsePublicSupabaseConfig(URL, KEY)).toEqual({ url: URL, publishableKey: KEY });
  });

  it("refuse une configuration incomplète en nommant la variable qui manque", () => {
    expect(() => parsePublicSupabaseConfig(URL, undefined)).toThrow(
      /NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY manque/,
    );
    expect(() => parsePublicSupabaseConfig(undefined, KEY)).toThrow(
      /NEXT_PUBLIC_SUPABASE_URL manque/,
    );
  });

  it("refuse une URL qui n'est pas http(s)", () => {
    expect(() => parsePublicSupabaseConfig("127.0.0.1:54331", KEY)).toThrow(
      /URL Supabase invalide/,
    );
    expect(() => parsePublicSupabaseConfig("ftp://example.com", KEY)).toThrow(
      /URL Supabase invalide/,
    );
  });
});

describe("getPublicSupabaseConfig", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("lit les variables NEXT_PUBLIC_ du build", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", URL);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", KEY);
    expect(getPublicSupabaseConfig()).toEqual({ url: URL, publishableKey: KEY });
    expect(isSupabaseConfigured()).toBe(true);
  });

  it("dit que le compte n'existe pas sans variables", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "");
    expect(isSupabaseConfigured()).toBe(false);
  });
});
