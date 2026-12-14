import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { syncResult, syncState } from "@/test/fake-account-sync";
import type { SyncResult } from "@/lib/sync/sync";
import type { SyncState } from "@/lib/sync/sync-controller";
import { SyncDetails } from "./sync-details";

const NOW = new Date("2026-12-11T15:00:00Z");

function renderDetails(sync: Partial<SyncState<SyncResult>> = {}) {
  const onSyncNow = vi.fn();
  const view = render(<SyncDetails sync={syncState(sync)} onSyncNow={onSyncNow} now={NOW} />);
  const rerender = (next: Partial<SyncState<SyncResult>>) =>
    view.rerender(<SyncDetails sync={syncState(next)} onSyncNow={onSyncNow} now={NOW} />);
  return { onSyncNow, rerender };
}

describe("SyncDetails", () => {
  it("dit que les personnages et les sorts sont synchronisés, et quand", () => {
    renderDetails();
    expect(screen.getByRole("heading", { level: 3, name: "Synchronisation" })).toBeInTheDocument();
    expect(
      screen.getByText("Vos personnages et vos sorts sont synchronisés avec ce compte."),
    ).toBeInTheDocument();
    const time = screen.getByText(/^aujourd'hui à/);
    expect(time.tagName).toBe("TIME");
    expect(time).toHaveAttribute("dateTime", "2026-12-11T10:42:00.000Z");
  });

  it("date une synchronisation d'un autre jour", () => {
    renderDetails({ lastSyncedAt: new Date("2026-12-09T10:42:00Z") });
    expect(screen.getByText(/^le 09\/12\/2026 à/)).toBeInTheDocument();
  });

  it("explique une coupure, et ne propose pas de synchroniser hors ligne", async () => {
    const user = userEvent.setup();
    const { onSyncNow } = renderDetails({ status: "offline" });
    expect(
      screen.getByText(/^Hors ligne : vos modifications restent sur cet appareil/),
    ).toBeInTheDocument();
    const button = screen.getByRole("button", { name: "Synchroniser maintenant" });
    expect(button).toHaveAttribute("aria-disabled", "true");
    await user.click(button);
    expect(onSyncNow).not.toHaveBeenCalled();
  });

  it("donne la cause d'un échec et annonce le nouvel essai", () => {
    renderDetails({ status: "error", error: new TypeError("Failed to fetch") });
    expect(
      screen.getByText(
        "La synchronisation a échoué : le serveur ne répond pas. Nouvel essai automatique.",
      ),
    ).toBeInTheDocument();
    // Une partie a pu passer depuis : la date est celle de la dernière passe complète.
    expect(screen.getByText(/^Dernière synchronisation complète :/)).toBeInTheDocument();
  });

  it("liste les documents écartés, par sorte, et ce qu'ils deviennent", () => {
    renderDetails({
      lastResult: syncResult({ character: { invalid: 1, rejected: 2 }, spell: { rejected: 1 } }),
    });
    expect(
      screen.getByText("Tout est synchronisé avec ce compte, sauf les éléments ci-dessous."),
    ).toBeInTheDocument();
    const items = screen.getAllByRole("listitem").map((item) => item.textContent);
    expect(items).toEqual([
      "Un personnage du compte ne se lit pas avec cette version de l'application : il reste sur le compte.",
      "2 personnages de cet appareil sont refusés par le serveur, sans doute parce qu'ils dépassent 1 Mo : ils restent sur cet appareil.",
      "Un sort de cet appareil est refusé par le serveur, sans doute parce qu'il dépasse 1 Mo : il reste sur cet appareil.",
    ]);
  });

  it("synchronise à la demande et annonce la fin de la passe (RGAA 7.5)", async () => {
    const user = userEvent.setup();
    const { onSyncNow, rerender } = renderDetails();
    await user.click(screen.getByRole("button", { name: "Synchroniser maintenant" }));
    expect(onSyncNow).toHaveBeenCalledOnce();

    act(() => rerender({ status: "syncing" }));
    expect(screen.getByText("Synchronisation en cours…")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Synchroniser maintenant" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(screen.getByRole("status")).toHaveTextContent("");

    act(() => rerender({ status: "idle", lastSyncedAt: new Date("2026-12-11T14:59:00Z") }));
    expect(screen.getByRole("status")).toHaveTextContent("Synchronisation terminée.");
  });

  it("annonce un échec répété après une passe demandée", async () => {
    const user = userEvent.setup();
    const failing = { status: "error" as const, error: new TypeError("Failed to fetch") };
    const { rerender } = renderDetails(failing);
    await user.click(screen.getByRole("button", { name: "Synchroniser maintenant" }));
    act(() => rerender({ status: "syncing" }));
    act(() => rerender(failing));
    expect(screen.getByRole("status")).toHaveTextContent(
      "La synchronisation a échoué : le serveur ne répond pas. Nouvel essai automatique.",
    );
  });

  it("annonce des personnages toujours écartés après une passe demandée", async () => {
    const user = userEvent.setup();
    const skipped = { lastResult: syncResult({ character: { rejected: 1 } }) };
    const { rerender } = renderDetails(skipped);
    await user.click(screen.getByRole("button", { name: "Synchroniser maintenant" }));
    act(() => rerender({ status: "syncing" }));
    act(() => rerender(skipped));
    expect(screen.getByRole("status")).toHaveTextContent(
      "Synchronisation terminée, sauf pour certains éléments.",
    );
  });

  it("laisse l'annonce générale dire un rétablissement, sans la doubler", async () => {
    const user = userEvent.setup();
    const { rerender } = renderDetails({ status: "error", error: new Error("boom") });
    await user.click(screen.getByRole("button", { name: "Synchroniser maintenant" }));
    act(() => rerender({ status: "syncing" }));
    act(() => rerender({ status: "idle" }));
    expect(screen.getByRole("status")).toHaveTextContent("");
  });

  it("n'annonce pas de fin pour une passe qu'on n'a pas demandée", () => {
    const { rerender } = renderDetails();
    act(() => rerender({ status: "syncing" }));
    act(() => rerender({ status: "idle" }));
    expect(screen.getByRole("status")).toHaveTextContent("");
  });
});
