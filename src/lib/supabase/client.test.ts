import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Le client est mémorisé au niveau du module : chaque test repart d'un module neuf.
async function loadClientModule() {
  vi.resetModules();
  return import("./client");
}

describe("getSupabaseClient", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("vaut null sans configuration : l'application ne change pas", async () => {
    const { getSupabaseClient } = await loadClientModule();
    expect(getSupabaseClient()).toBeNull();
  });

  it("crée un seul client quand le projet est configuré", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54331");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
    const { getSupabaseClient } = await loadClientModule();
    const client = getSupabaseClient();
    expect(client).not.toBeNull();
    expect(getSupabaseClient()).toBe(client);
  });
});
