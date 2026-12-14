import { render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { describe, expect, it, vi } from "vitest";
import { AccountSync } from "@/lib/sync/account-sync";
import { FakeAuthService } from "@/test/fake-auth-service";
import { RepositoryProvider, useAccountSync } from "./repository-provider";

// Un build avec projet Supabase : le module de synchronisation est chargé par import(), ici
// remplacé par un compte sur un faux service d'authentification.
vi.mock("@/lib/supabase/public-env", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/supabase/public-env")>()),
  isSupabaseConfigured: () => true,
}));

vi.mock("@/lib/sync/browser-account-sync", () => ({
  createBrowserAccountSync: vi.fn(
    ({
      characters,
      spells,
    }: Pick<ConstructorParameters<typeof AccountSync>[0], "characters" | "spells">) =>
      new AccountSync({
        auth: new FakeAuthService(),
        characters,
        spells,
        state: {} as never,
        makeRemote: () => {
          throw new Error("aucun envoi sans session");
        },
        env: { isOnline: () => true, onOnlineChange: () => () => {}, onVisible: () => () => {} },
      }),
  ),
}));

let mounts = 0;

function Probe() {
  const { state } = useAccountSync();
  useEffect(() => {
    mounts += 1;
  }, []);
  return <p>{state.status}</p>;
}

describe("RepositoryProvider avec un projet Supabase", () => {
  it("charge le compte sans remonter l'application quand le module arrive", async () => {
    mounts = 0;
    render(
      <RepositoryProvider>
        <Probe />
      </RepositoryProvider>,
    );
    expect(screen.getByText("loading")).toBeInTheDocument();

    expect(await screen.findByText("signed-out")).toBeInTheDocument();
    expect(mounts).toBe(1);
  });
});
