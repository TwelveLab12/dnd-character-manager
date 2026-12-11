import { act, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { LocalStorageCharacterRepository } from "@/repositories/local-storage/local-storage-character-repository";
import {
  RepositoryProvider,
  useRemoteChanges,
  type RemoteChanges,
} from "@/repositories/repository-provider";
import { makeTestCharacter } from "@/test/fixtures";
import { StoreProvider, useCharacterStore } from "./store-provider";

let remoteChanges: RemoteChanges | null = null;

function Names() {
  const characters = useCharacterStore((state) => state.characters);
  const isLoading = useCharacterStore((state) => state.isLoading);
  const load = useCharacterStore((state) => state.load);
  const changes = useRemoteChanges();
  useEffect(() => {
    remoteChanges = changes;
    void load();
  }, [changes, load]);
  return (
    <>
      {isLoading && <p>Chargement</p>}
      <ul>
        {characters.map((character) => (
          <li key={character.id}>{character.name}</li>
        ))}
      </ul>
    </>
  );
}

beforeEach(() => {
  window.localStorage.clear();
  remoteChanges = null;
});

describe("StoreProvider : versions reçues du serveur (docs/adr/0075, règle b)", () => {
  it("recharge les personnages quand une version reçue les a changés", async () => {
    render(
      <RepositoryProvider>
        <StoreProvider>
          <Names />
        </StoreProvider>
      </RepositoryProvider>,
    );
    await screen.findByRole("list");

    // Ce que fait la synchronisation : écrire la version reçue, puis prévenir.
    await new LocalStorageCharacterRepository().applyRemote(
      makeTestCharacter({ id: "yomi", name: "Yomi" }),
    );
    expect(screen.queryByText("Yomi")).not.toBeInTheDocument();
    await act(async () => remoteChanges?.emit("character"));

    expect(await screen.findByText("Yomi")).toBeInTheDocument();
    expect(screen.queryByText("Chargement")).not.toBeInTheDocument();
  });
});
