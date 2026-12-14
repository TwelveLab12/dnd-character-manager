import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { downloadJson } from "@/import-export/exporter";
import { AccountSync } from "@/lib/sync/account-sync";
import type { SyncedDocument } from "@/lib/sync/documents";
import type { RemoteDocumentStore } from "@/lib/sync/remote";
import { LocalStorageCharacterRepository } from "@/repositories/local-storage/local-storage-character-repository";
import { LocalStorageSpellRepository } from "@/repositories/local-storage/local-storage-spell-repository";
import { LocalStorageSyncStateStore } from "@/repositories/local-storage/local-storage-sync-state";
import { AccountSyncProvider, RepositoryProvider } from "@/repositories/repository-provider";
import { a11yViolations } from "@/test/a11y";
import { FakeAuthService } from "@/test/fake-auth-service";
import { makeTestCharacter, makeTestSpell } from "@/test/fixtures";
import { AccountPage } from "./account-page";

vi.mock("@/import-export/exporter", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/import-export/exporter")>()),
  downloadJson: vi.fn(),
}));

const EMAIL = "joueur@example.com";
const USER_ID = `user-${EMAIL}`;

/** Le serveur : ce qui lui est envoyé ; il n'a rien à rendre. */
function recordingRemote() {
  const pushed: string[] = [];
  const remote: RemoteDocumentStore = {
    pull: async () => ({ rows: [], hasMore: false }),
    push: async (_kind: string, document: SyncedDocument) => {
      pushed.push(document.id);
      return "applied";
    },
    fetch: async () => null,
  };
  return { remote, pushed, makeRemote: vi.fn(() => remote) };
}

let stop: () => void = () => {};

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  stop();
  vi.mocked(downloadJson).mockClear();
});

function renderPage({ signedIn = true } = {}) {
  const auth = new FakeAuthService({
    accounts: [EMAIL],
    session: signedIn ? { user: { id: USER_ID, email: EMAIL } } : null,
  });
  const server = recordingRemote();
  const state = new LocalStorageSyncStateStore();
  const account = new AccountSync({
    auth,
    characters: new LocalStorageCharacterRepository(),
    spells: new LocalStorageSpellRepository(),
    state,
    makeRemote: server.makeRemote,
    env: { isOnline: () => true, onOnlineChange: () => () => {}, onVisible: () => () => {} },
    controller: { debounceMs: 5, retryBaseMs: 5 },
  });
  stop = account.start();
  const view = render(
    <RepositoryProvider>
      <AccountSyncProvider account={account}>
        <AccountPage auth={auth} />
      </AccountSyncProvider>
    </RepositoryProvider>,
  );
  return { ...view, auth, server, state, user: userEvent.setup() };
}

async function addCharacters(...names: string[]) {
  const repository = new LocalStorageCharacterRepository();
  for (const name of names) await repository.create(makeTestCharacter({ id: name, name }));
}

async function addSpells(...names: string[]) {
  await new LocalStorageSpellRepository().upsertMany(
    names.map((name) => makeTestSpell({ id: name, name })),
  );
}

describe("AccountPage : accord à la première connexion (#242)", () => {
  it("demande l'accord quand l'appareil a des personnages, et n'envoie rien avant", async () => {
    await addCharacters("Yomi", "Murrik");
    const { server, user } = renderPage();

    await screen.findByRole("heading", { level: 2, name: "Données de cet appareil" });
    expect(screen.getByText(/Cet appareil contient 2 personnages\./)).toBeInTheDocument();
    expect(server.makeRemote).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Envoyer à mon compte" }));

    const heading = await screen.findByRole("heading", { level: 2, name: "Connecté" });
    expect(heading).toHaveFocus();
    await waitFor(() => expect(server.pushed.sort()).toEqual(["Murrik", "Yomi"]));
  });

  it("compte les personnages et les sorts, au singulier comme au pluriel", async () => {
    await addCharacters("Yomi");
    await addSpells("Soin", "Aide");
    renderPage();
    expect(
      await screen.findByText(/Cet appareil contient un personnage et 2 sorts\./),
    ).toBeInTheDocument();
    expect(screen.getByText(/Rien n’est envoyé avant votre réponse\./)).toBeInTheDocument();
  });

  it("demande l'accord pour les sorts d'un appareil déjà connecté (docs/adr/0079)", async () => {
    await addCharacters("Yomi");
    await addSpells("Soin");
    await new LocalStorageSyncStateStore().grantConsent(USER_ID, ["character"]);
    const { container, server, state, user } = renderPage();

    expect(await screen.findByText(/Cet appareil contient un sort\./)).toBeInTheDocument();
    expect(screen.getByText(/Ce compte synchronise déjà vos personnages\./)).toBeInTheDocument();
    expect(screen.getByText(/rien n’est envoyé ni reçu, vos personnages compris/)).toBeVisible();
    expect(await a11yViolations(container)).toEqual([]);
    expect(server.makeRemote).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Envoyer à mon compte" }));
    expect(await screen.findByRole("heading", { level: 2, name: "Connecté" })).toHaveFocus();
    await waitFor(() => expect(server.pushed.sort()).toEqual(["Soin", "Yomi"]));
    expect(await state.consentedKinds(USER_ID)).toEqual(new Set(["character", "spell"]));
  });

  it("« Ne pas synchroniser cet appareil » déconnecte, sans retenir d'accord", async () => {
    await addCharacters("Yomi");
    const { auth, server, state, user } = renderPage();

    const decline = await screen.findByRole("button", { name: "Ne pas synchroniser cet appareil" });
    expect(decline).toHaveAccessibleDescription(
      "Vous serez déconnecté ; vos personnages et vos sorts restent sur cet appareil.",
    );
    await user.click(decline);

    expect(await screen.findByRole("heading", { level: 2, name: "Se connecter" })).toHaveFocus();
    expect(await auth.getSession()).toBeNull();
    expect(await state.consentedKinds(USER_ID)).toEqual(new Set());
    expect(server.makeRemote).not.toHaveBeenCalled();
  });

  it("signale un appareil déjà synchronisé avec un autre compte", async () => {
    await addCharacters("Yomi");
    await new LocalStorageSyncStateStore().grantConsent("user-autre@example.com", ["character"]);
    renderPage();

    const warning = await screen.findByText(/a déjà été synchronisé avec un autre compte/);
    // « Attention » est écrit : l'icône seule ne le dirait pas à un lecteur d'écran (RGAA 1.2).
    expect(warning.closest("p")).toHaveTextContent(/^Attention : cet appareil/);
  });

  it("annonce l'attente pendant la déconnexion, et garde le focus sur le bouton (RGAA 7.5)", async () => {
    await addCharacters("Yomi");
    const { auth, user } = renderPage();
    const decline = await screen.findByRole("button", { name: "Ne pas synchroniser cet appareil" });
    const release = auth.hold("signOut");

    await user.click(decline);
    expect(screen.getByRole("status")).toHaveTextContent("Déconnexion…");
    expect(decline).toHaveAttribute("aria-disabled", "true");
    expect(decline).toHaveFocus();
    expect(screen.getByRole("button", { name: "Envoyer à mon compte" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );

    release();
    expect(await screen.findByRole("heading", { level: 2, name: "Se connecter" })).toHaveFocus();
  });

  it("ne promet pas de retrouver du contenu quand l'appareil ne garde que des suppressions", async () => {
    await addCharacters("Yomi");
    await new LocalStorageCharacterRepository().delete("Yomi");
    renderPage();

    expect(
      await screen.findByText(/les personnages ont été supprimés : leur suppression sera envoyée/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/se retrouve sur vos autres appareils/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Synchroniser cet appareil" })).toBeInTheDocument();
  });

  it("« Exporter tout d'abord » télécharge la sauvegarde complète, sans rien envoyer", async () => {
    await addCharacters("Yomi");
    const { server, user } = renderPage();

    await user.click(await screen.findByRole("button", { name: "Exporter tout d’abord" }));

    await waitFor(() => expect(downloadJson).toHaveBeenCalledOnce());
    const [filename, content] = vi.mocked(downloadJson).mock.calls[0]!;
    expect(filename).toBe("sauvegarde.json");
    expect(content).toContain('"Yomi"');
    expect(server.makeRemote).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { level: 2, name: "Données de cet appareil" }));
  });

  it("un appareil vide passe directement à « Connecté »", async () => {
    const { server } = renderPage();
    await screen.findByRole("heading", { level: 2, name: "Connecté" });
    expect(server.makeRemote).toHaveBeenCalledOnce();
  });

  it("n'a pas de violation WCAG, et se valide au clavier", async () => {
    await addCharacters("Yomi", "Murrik");
    await new LocalStorageSyncStateStore().grantConsent("user-autre@example.com", ["character"]);
    const { container, server, user } = renderPage();
    const heading = await screen.findByRole("heading", {
      level: 2,
      name: "Données de cet appareil",
    });
    expect(await a11yViolations(container)).toEqual([]);

    heading.focus();
    await user.tab();
    expect(screen.getByRole("button", { name: "Envoyer à mon compte" })).toHaveFocus();
    await user.keyboard("{Enter}");

    await screen.findByRole("heading", { level: 2, name: "Connecté" });
    await waitFor(() => expect(server.pushed).toHaveLength(2));
  });
});
