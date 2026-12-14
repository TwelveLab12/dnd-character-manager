import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { a11yViolations } from "@/test/a11y";
import { fakeAccountSync, signedIn, SYNC_USER } from "@/test/fake-account-sync";
import { AccountSyncProvider } from "@/repositories/repository-provider";
import { AccountLink } from "./account-link";

function renderLink(account = fakeAccountSync({ status: "signed-out" })) {
  const view = render(
    <AccountSyncProvider account={account}>
      <AccountLink />
    </AccountSyncProvider>,
  );
  return { ...view, account };
}

describe("AccountLink", () => {
  it("reste « Compte » sans compte connecté", () => {
    renderLink();
    expect(screen.getByRole("link", { name: "Compte" })).toHaveAttribute("href", "/account");
  });

  it("ajoute l'état de la synchronisation à son nom, et le suit", async () => {
    const { account, container } = renderLink(fakeAccountSync(signedIn()));
    expect(screen.getByRole("link", { name: "Compte (synchronisé)" })).toBeInTheDocument();
    expect(await a11yViolations(container)).toEqual([]);

    act(() => account.set(signedIn({ status: "offline" })));
    expect(screen.getByRole("link", { name: "Compte (hors ligne)" })).toBeInTheDocument();

    act(() => account.set(signedIn({ status: "error", error: new Error("boom") })));
    expect(
      screen.getByRole("link", { name: "Compte (erreur de synchronisation)" }),
    ).toBeInTheDocument();

    act(() =>
      account.set({
        status: "consent",
        user: SYNC_USER,
        localCounts: { spell: 1 },
        deletedCounts: {},
        unreadable: [],
        alreadySyncing: true,
        otherAccount: false,
      }),
    );
    expect(screen.getByRole("link", { name: "Compte (accord attendu)" })).toBeInTheDocument();
    // Visible de tous, pas seulement dans le nom du lien : la synchronisation attend le joueur.
    expect(screen.getByText("(accord attendu)")).not.toHaveClass("sr-only");
  });
});
