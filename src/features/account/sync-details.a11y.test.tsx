import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { a11yViolations } from "@/test/a11y";
import { syncResult, syncState } from "@/test/fake-account-sync";
import { SyncDetails } from "./sync-details";

describe("SyncDetails (accessibilité)", () => {
  it("n'a pas de violation WCAG, dans chaque état", async () => {
    for (const sync of [
      syncState(),
      syncState({ status: "syncing" }),
      syncState({ status: "offline" }),
      syncState({ status: "error", error: new Error("boom") }),
      syncState({ lastResult: syncResult({ character: { invalid: 1, rejected: 1 } }) }),
    ]) {
      const { container, unmount } = render(<SyncDetails sync={sync} onSyncNow={() => {}} />);
      expect(await a11yViolations(container)).toEqual([]);
      unmount();
    }
  });

  it("se déclenche au clavier", async () => {
    const user = userEvent.setup();
    const onSyncNow = vi.fn();
    render(<SyncDetails sync={syncState()} onSyncNow={onSyncNow} />);

    await user.tab();
    expect(screen.getByRole("button", { name: "Synchroniser maintenant" })).toHaveFocus();
    await user.keyboard("{Enter}");
    await user.keyboard(" ");
    expect(onSyncNow).toHaveBeenCalledTimes(2);
  });
});
