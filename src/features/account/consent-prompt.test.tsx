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

    await screen.findByRole("heading", { level: 2, name: "Réunir cet appareil et votre compte ?" });
    expect(screen.getByText(/Cet appareil contient 2 personnages\./)).toBeInTheDocument();
    expect(server.makeRemote).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Réunir avec mon compte" }));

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
    expect(screen.getByText(/est en pause, y compris pour vos personnages\./)).toBeVisible();
    expect(screen.getByText(/^Si un sort diffère d'un côté à l'autre/)).toBeVisible();
    // Refuser arrête aussi ce qui marchait déjà : le bouton et sa description le disent.
    expect(
      screen.getByRole("button", { name: "Arrêter la synchronisation de cet appareil" }),
    ).toHaveAccessibleDescription(/vos personnages ne se synchroniseront plus non plus/);
    expect(await a11yViolations(container)).toEqual([]);
    expect(server.makeRemote).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Réunir avec mon compte" }));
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
    // Le bouton annonce ce qu'il envoie, et l'avertissement (RGAA 11.9).
    expect(
      screen.getByRole("button", { name: "Réunir avec mon compte" }),
    ).toHaveAccessibleDescription(
      /^Cet appareil contient un personnage\. .* Attention : cet appareil a déjà été synchronisé/,
    );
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
    expect(screen.getByRole("button", { name: "Réunir avec mon compte" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );

    release();
    expect(await screen.findByRole("heading", { level: 2, name: "Se connecter" })).toHaveFocus();
  });

  it("dit que les contenus sont réunis, et quelle version est gardée (#254)", async () => {
    await addCharacters("Yomi");
    await addSpells("Soin");
    renderPage();

    expect(
      await screen.findByText(/Ce contenu sera réuni avec celui de votre compte/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Si un personnage ou un sort diffère d'un côté à l'autre, la version modifiée en dernier est gardée ; dans le doute, celle du compte.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/supprimé/)).not.toBeInTheDocument();
  });

  it("annonce les suppressions qui partiront, même quand il reste des sorts (#254)", async () => {
    await addCharacters("Yomi");
    await addSpells("Soin", "Aide", "Lueur");
    const spells = new LocalStorageSpellRepository();
    await spells.delete("Aide");
    await spells.delete("Lueur");
    const { container } = renderPage();

    expect(
      await screen.findByText(
        "Sur cet appareil, 2 sorts ont été supprimés : ils le seront aussi sur votre compte et vos autres appareils, sauf s'ils y ont été modifiés depuis.",
      ),
    ).toBeInTheDocument();
    // Le bouton annonce aussi les suppressions qu'il envoie (RGAA 11.9).
    expect(
      screen.getByRole("button", { name: "Réunir avec mon compte" }),
    ).toHaveAccessibleDescription(
      /^Cet appareil contient un personnage et un sort\. .* Sur cet appareil, 2 sorts ont été supprimés/,
    );
    expect(await a11yViolations(container)).toEqual([]);
  });

  it("ne promet pas de réunir du contenu quand l'appareil ne garde que des suppressions", async () => {
    await addCharacters("Yomi");
    await new LocalStorageCharacterRepository().delete("Yomi");
    renderPage();

    expect(
      await screen.findByText(/un personnage a été supprimé : il le sera aussi sur votre compte/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/sera réuni/)).not.toBeInTheDocument();
    expect(screen.queryByText(/diffère d'un côté à l'autre/)).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Synchroniser cet appareil" }),
    ).toHaveAccessibleDescription(/^Sur cet appareil, un personnage a été supprimé/);
    expect(
      screen.getByRole("heading", { level: 2, name: "Synchroniser cet appareil ?" }),
    ).toBeInTheDocument();
  });

  it("dit qu'une sorte ne se lit pas, sans la donner pour supprimée", async () => {
    await addCharacters("Yomi");
    window.localStorage.setItem("dnd-character-manager:v1:spells", "{cassé");
    renderPage();
    expect(
      await screen.findByText(
        /contient un personnage\. .* les sorts ne se lisent pas : ils ne seront ni envoyés ni reçus\./,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/supprimés/)).not.toBeInTheDocument();
  });

  it("décrit le bouton même quand l'appareil n'a qu'un stockage illisible", async () => {
    window.localStorage.setItem("dnd-character-manager:v1:spells", "{cassé");
    renderPage();
    expect(
      await screen.findByRole("button", { name: "Synchroniser cet appareil" }),
    ).toHaveAccessibleDescription(/^Sur cet appareil, les sorts ne se lisent pas/);
  });

  it("annonce l'attente pendant l'accord (RGAA 7.5)", async () => {
    await addCharacters("Yomi");
    const { state, user } = renderPage();
    const merge = await screen.findByRole("button", { name: "Réunir avec mon compte" });
    let release = () => {};
    const grant = state.grantConsent.bind(state);
    vi.spyOn(state, "grantConsent").mockImplementation(async (...args) => {
      await new Promise<void>((resolve) => (release = resolve));
      return grant(...args);
    });

    await user.click(merge);
    expect(screen.getByRole("status")).toHaveTextContent("Synchronisation en cours…");
    expect(merge).toHaveAttribute("aria-disabled", "true");
    expect(merge).toHaveFocus();

    release();
    expect(await screen.findByRole("heading", { level: 2, name: "Connecté" })).toHaveFocus();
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
    expect(
      screen.getByRole("heading", { level: 2, name: "Réunir cet appareil et votre compte ?" }),
    ).toBeInTheDocument();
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
      name: "Réunir cet appareil et votre compte ?",
    });
    expect(await a11yViolations(container)).toEqual([]);

    heading.focus();
    await user.tab();
    expect(screen.getByRole("button", { name: "Réunir avec mon compte" })).toHaveFocus();
    await user.keyboard("{Enter}");

    await screen.findByRole("heading", { level: 2, name: "Connecté" });
    await waitFor(() => expect(server.pushed).toHaveLength(2));
  });
});
