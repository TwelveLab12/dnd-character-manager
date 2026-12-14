import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocalStorageCharacterRepository } from "@/repositories/local-storage/local-storage-character-repository";
import { RepositoryProvider } from "@/repositories/repository-provider";
import { StoreProvider } from "@/stores/store-provider";
import { makeTestCharacter, makeTestSpell } from "@/test/fixtures";
import { LATEST_CHANGELOG_ID } from "@/features/changelog/changelog-entries";
import { CharacterList } from "./character-list";

function renderCharacterList() {
  return render(
    <RepositoryProvider>
      <StoreProvider>
        <CharacterList />
      </StoreProvider>
    </RepositoryProvider>,
  );
}

async function createCharacter(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: /nouveau personnage/i }));
  await user.type(screen.getByLabelText(/^nom$/i), "Elara Duskwood");
  await user.type(screen.getByLabelText(/^classe$/i), "Clerc");
  await user.click(screen.getByRole("button", { name: /^créer$/i }));
}

async function pasteIntoJsonField(
  user: ReturnType<typeof userEvent.setup>,
  dialog: HTMLElement,
  json: string,
) {
  const textarea = within(dialog).getByLabelText(/json/i);
  await user.click(textarea);
  // user.paste (pas user.type) : le JSON contient des accolades, que user-event.type
  // interpréterait comme des codes de touche spéciaux ("{enter}"...).
  await user.paste(json);
}

async function openFromDataPanel(user: ReturnType<typeof userEvent.setup>, action: RegExp) {
  await user.click(screen.getByRole("button", { name: /import \/ export/i }));
  const panel = await screen.findByRole("dialog", { name: /import \/ export/i });
  await user.click(within(panel).getByRole("button", { name: action }));
}

const demoBackup = readFileSync(join(process.cwd(), "public/demo/demo-backup.json"), "utf8");

function stubDemoFetch() {
  const fetchMock = vi.fn(async () => new Response(demoBackup, { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("CharacterList", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    window.history.replaceState(null, "", "/");
  });

  it("ne mène au compte que si le build connaît un projet Supabase (ADR 0077)", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "");
    const { unmount } = renderCharacterList();
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("link", { name: "Compte" })).not.toBeInTheDocument();
    unmount();

    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54331");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
    renderCharacterList();
    expect(await screen.findByRole("link", { name: "Compte" })).toHaveAttribute("href", "/account");
  });

  it("loads the demo characters from the empty state", async () => {
    stubDemoFetch();
    const user = userEvent.setup();
    renderCharacterList();

    await user.click(
      await screen.findByRole("button", { name: /charger les personnages de démo/i }),
    );

    expect(await screen.findByText("Yomi Tsuki")).toBeInTheDocument();
    expect(screen.getAllByRole("article")).toHaveLength(4);
  });

  it("loads the demo from ?demo=1 and cleans the URL", async () => {
    stubDemoFetch();
    window.history.replaceState(null, "", "/?demo=1");
    renderCharacterList();

    expect(await screen.findByText("Yomi Tsuki")).toBeInTheDocument();
    expect(window.location.search).toBe("");
  });

  it("ignores ?demo=1 when the player already has characters", async () => {
    const fetchMock = stubDemoFetch();
    const user = userEvent.setup();
    const { unmount } = renderCharacterList();
    await createCharacter(user);
    await screen.findByText("Elara Duskwood");
    unmount();

    window.history.replaceState(null, "", "/?demo=1");
    renderCharacterList();

    expect(await screen.findByText("Elara Duskwood")).toBeInTheDocument();
    await waitFor(() => expect(window.location.search).toBe(""));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByText("Yomi Tsuki")).not.toBeInTheDocument();
  });

  it("shows an empty state, then creates and lists a character", async () => {
    const user = userEvent.setup();
    renderCharacterList();

    expect(await screen.findByText(/aucun personnage/i)).toBeInTheDocument();

    await createCharacter(user);

    expect(await screen.findByText("Elara Duskwood")).toBeInTheDocument();
    expect(screen.getByText(/^clerc$/i)).toBeInTheDocument();
    expect(screen.getByText(/niv\./i)).toHaveTextContent(/niv\.\s*1/i);
  });

  it("shows AC and HP like the play summary, and makes the whole card a link to play", async () => {
    const user = userEvent.setup();
    renderCharacterList();

    await createCharacter(user);
    const card = await screen.findByRole("article", { name: "Elara Duskwood" });

    expect(within(card).getByRole("img", { name: /points de vie/i })).toBeInTheDocument();
    expect(within(card).getByRole("img", { name: /classe d'armure/i })).toBeInTheDocument();
    expect(within(card).getByRole("link", { name: /jouer avec elara duskwood/i })).toHaveAttribute(
      "href",
      expect.stringMatching(/^\/characters\/[^/]+$/),
    );
    expect(within(card).getByRole("link", { name: /modifier/i })).toHaveAttribute(
      "href",
      expect.stringMatching(/^\/characters\/[^/]+\/edit$/),
    );
  });

  it("applies each character's theme to its card", async () => {
    await new LocalStorageCharacterRepository().create(
      makeTestCharacter({ name: "Ilyana", themeId: "selune" }),
    );
    renderCharacterList();

    const card = await screen.findByRole("article", { name: "Ilyana" });
    expect(card.closest("[data-theme]")).toHaveAttribute("data-theme", "selune");
  });

  it("deletes a character after confirmation", async () => {
    const user = userEvent.setup();
    renderCharacterList();

    await createCharacter(user);
    await screen.findByText("Elara Duskwood");

    await user.click(screen.getByRole("button", { name: /supprimer/i }));
    const dialog = await screen.findByRole("alertdialog");
    // La suppression suit sur les autres appareils du compte : la confirmation le dit (#257).
    expect(dialog).toHaveAccessibleDescription(
      "Le personnage sera supprimé de cet appareil, et de vos autres appareils s’ils sont synchronisés avec le même compte. Cette action est irréversible.",
    );
    await user.click(within(dialog).getByRole("button", { name: /^supprimer$/i }));

    await waitFor(() => expect(screen.queryByText("Elara Duskwood")).not.toBeInTheDocument());
    expect(await screen.findByText(/aucun personnage/i)).toBeInTheDocument();
  });

  it("groups imports and exports in a side panel, closing it when an import opens", async () => {
    const user = userEvent.setup();
    renderCharacterList();
    await screen.findByText(/aucun personnage/i);

    expect(
      screen.queryByRole("button", { name: /importer des personnages/i }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /import \/ export/i }));
    const panel = await screen.findByRole("dialog", { name: /import \/ export/i });
    expect(panel).toHaveAccessibleDescription(
      /^Vos personnages et vos sorts sont enregistrés dans ce navigateur, et dans votre compte si cet appareil est synchronisé\./,
    );
    // Rien à exporter tant qu'il n'y a pas de données.
    expect(within(panel).getByRole("button", { name: /exporter les personnages/i })).toBeDisabled();
    expect(within(panel).getByRole("button", { name: /exporter tout/i })).toBeDisabled();

    await user.click(within(panel).getByRole("button", { name: /importer des personnages/i }));
    expect(
      await screen.findByRole("dialog", { name: /importer des personnages/i }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: /import \/ export/i })).not.toBeInTheDocument(),
    );
  });

  it("imports a character from pasted JSON", async () => {
    const user = userEvent.setup();
    renderCharacterList();

    await openFromDataPanel(user, /importer des personnages/i);
    const dialog = await screen.findByRole("dialog");
    await pasteIntoJsonField(
      user,
      dialog,
      JSON.stringify([makeTestCharacter({ name: "Elara Duskwood" })]),
    );
    await user.click(within(dialog).getByRole("button", { name: /^analyser$/i }));

    expect(await within(dialog).findByText("Elara Duskwood")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: /^importer \(1\)$/i }));
    expect(await within(dialog).findByText(/1 ajouté/i)).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: /^fermer$/i }));
    expect(await screen.findByText("Elara Duskwood")).toBeInTheDocument();
  });

  it("imports a full backup (characters + spells) from pasted JSON", async () => {
    const user = userEvent.setup();
    renderCharacterList();

    const backup = {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      characters: [makeTestCharacter({ name: "Elara Duskwood" })],
      spells: [makeTestSpell({ id: "fireball" })],
    };

    await openFromDataPanel(user, /importer une sauvegarde/i);
    const dialog = await screen.findByRole("dialog");
    await pasteIntoJsonField(user, dialog, JSON.stringify(backup));
    await user.click(within(dialog).getByRole("button", { name: /^analyser$/i }));

    expect(await within(dialog).findByText("Elara Duskwood")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: /^importer \(2\)$/i }));

    expect(await within(dialog).findByText(/personnages : 1 ajouté/i)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: /^fermer$/i }));
    expect(await screen.findByText("Elara Duskwood")).toBeInTheDocument();
  });

  it("imports valid characters from a backup even when a spell entry is invalid", async () => {
    const user = userEvent.setup();
    renderCharacterList();

    const backup = {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      characters: [makeTestCharacter({ name: "Elara Duskwood" })],
      spells: [{ name: "Sort cassé" }],
    };

    await openFromDataPanel(user, /importer une sauvegarde/i);
    const dialog = await screen.findByRole("dialog");
    await pasteIntoJsonField(user, dialog, JSON.stringify(backup));
    await user.click(within(dialog).getByRole("button", { name: /^analyser$/i }));

    expect(await within(dialog).findByText("Elara Duskwood")).toBeInTheDocument();
    expect(within(dialog).getByText(/invalide/i)).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: /^importer \(1\)$/i }));
    expect(await within(dialog).findByText(/personnages : 1 ajouté/i)).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: /^fermer$/i }));
    expect(await screen.findByText("Elara Duskwood")).toBeInTheDocument();
  });

  it("flags unseen changelog entries on the Nouveautés link", async () => {
    renderCharacterList();
    const link = await screen.findByRole("link", { name: /Nouveautés/ });
    expect(link).toHaveAttribute("href", "/changelog");
    expect(link).toHaveTextContent("Nouveautés (non lues)");
  });

  it("drops the flag once the latest entry has been seen", async () => {
    window.localStorage.setItem("dnd-character-manager:changelog-seen", LATEST_CHANGELOG_ID!);
    renderCharacterList();
    const link = await screen.findByRole("link", { name: /Nouveautés/ });
    expect(link).not.toHaveTextContent("non lues");
  });
});
