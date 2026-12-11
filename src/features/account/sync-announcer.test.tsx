import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { fakeAccountSync, signedIn } from "@/test/fake-account-sync";
import { AccountSyncProvider } from "@/repositories/repository-provider";
import { SyncAnnouncer } from "./sync-announcer";

function renderAnnouncer() {
  const account = fakeAccountSync({ status: "loading" });
  render(
    <AccountSyncProvider account={account}>
      <SyncAnnouncer />
    </AccountSyncProvider>,
  );
  return account;
}

describe("SyncAnnouncer", () => {
  it("reste muet à la connexion et à chaque passe réussie", () => {
    const account = renderAnnouncer();
    act(() => account.set(signedIn({ status: "syncing", lastSyncedAt: null })));
    act(() => account.set(signedIn()));
    act(() => account.set(signedIn({ status: "syncing" })));
    act(() => account.set(signedIn()));
    expect(screen.getByRole("status")).toHaveTextContent("");
    expect(screen.getByRole("alert")).toHaveTextContent("");
  });

  it("annonce une coupure puis le rétablissement, et un échec en urgence", () => {
    const account = renderAnnouncer();
    act(() => account.set(signedIn()));

    act(() => account.set(signedIn({ status: "offline" })));
    expect(screen.getByRole("status")).toHaveTextContent(/^Hors ligne/);

    act(() => account.set(signedIn({ status: "syncing" })));
    act(() => account.set(signedIn()));
    expect(screen.getByRole("status")).toHaveTextContent("Synchronisation rétablie.");

    act(() => account.set(signedIn({ status: "error", error: new Error("boom") })));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "La synchronisation de vos personnages a échoué. Le détail est sur la page Compte.",
    );
    expect(screen.getByRole("status")).toHaveTextContent("");
  });

  it("change le texte quand la même annonce revient, pour qu'elle soit relue", () => {
    const account = renderAnnouncer();
    act(() => account.set(signedIn()));
    act(() => account.set(signedIn({ status: "offline" })));
    const first = screen.getByRole("status").textContent;
    // Déconnexion puis reconnexion hors ligne : la même phrase, sans autre annonce entre les deux.
    act(() => account.set({ status: "signed-out" }));
    act(() => account.set(signedIn()));
    act(() => account.set(signedIn({ status: "offline" })));
    const second = screen.getByRole("status").textContent;
    expect(second?.trim()).toBe(first?.trim());
    expect(second).not.toBe(first);
  });
});
