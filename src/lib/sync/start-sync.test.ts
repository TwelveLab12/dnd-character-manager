// @vitest-environment node
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { LocalStorageCharacterRepository } from "@/repositories/local-storage/local-storage-character-repository";
import { LocalStorageSyncStateStore } from "@/repositories/local-storage/local-storage-sync-state";
import { makeTestCharacter } from "@/test/fixtures";
import { MemoryStorage } from "@/test/memory-storage";
import { PgliteRemoteStore } from "@/test/pglite-remote-store";
import { createSupabaseTestDatabase, type SupabaseTestDatabase } from "@/test/supabase-database";
import { characterSyncKind } from "./character-sync";
import { startSync, type SyncEnvironment, type SyncRuntime } from "./start-sync";

const ALICE = "11111111-1111-4111-8111-111111111111";

let server: SupabaseTestDatabase;

beforeAll(async () => {
  server = await createSupabaseTestDatabase();
});

afterAll(async () => {
  await server.db.close();
});

beforeEach(async () => {
  await server.db.exec("truncate auth.users cascade");
  await server.db.query("insert into auth.users (id) values ($1)", [ALICE]);
});

/** Un environnement que le test pilote : réseau, retour sur l'application. */
function fakeEnvironment(online = true) {
  const onlineListeners = new Set<(online: boolean) => void>();
  const visibleListeners = new Set<() => void>();
  const env: SyncEnvironment = {
    isOnline: () => online,
    onOnlineChange: (listener) => {
      onlineListeners.add(listener);
      return () => onlineListeners.delete(listener);
    },
    onVisible: (listener) => {
      visibleListeners.add(listener);
      return () => visibleListeners.delete(listener);
    },
  };
  return {
    env,
    setOnline(next: boolean) {
      online = next;
      for (const listener of onlineListeners) listener(next);
    },
    show() {
      for (const listener of visibleListeners) listener();
    },
    listenerCount: () => onlineListeners.size + visibleListeners.size,
  };
}

const runtimes: SyncRuntime[] = [];

function setup(options: { online?: boolean; onRemoteChange?: (kind: string) => void } = {}) {
  const storage = new MemoryStorage();
  const repository = new LocalStorageCharacterRepository({ storage });
  const environment = fakeEnvironment(options.online ?? true);
  const runtime = startSync({
    userId: ALICE,
    remote: new PgliteRemoteStore(server, ALICE),
    state: new LocalStorageSyncStateStore({ storage }),
    kinds: [characterSyncKind(repository)],
    localWrites: [(listener) => repository.onLocalWrite(listener)],
    env: environment.env,
    onRemoteChange: options.onRemoteChange,
    controller: { debounceMs: 10, retryBaseMs: 10 },
  });
  runtimes.push(runtime);
  return { repository, environment, runtime };
}

const serverIds = async () =>
  (await server.as<{ id: string }>(ALICE, "select id from public.documents order by id")).rows.map(
    (row) => row.id,
  );

const until = (check: () => Promise<boolean> | boolean) =>
  vi.waitFor(async () => expect(await check()).toBe(true), { timeout: 3_000, interval: 10 });

describe("startSync", () => {
  afterEach(() => {
    for (const runtime of runtimes.splice(0)) runtime.stop();
  });

  it("fait une première passe tout de suite", async () => {
    const { runtime } = setup();
    await until(() => runtime.controller.getState().lastSyncedAt !== null);
    expect(runtime.controller.getState().status).toBe("idle");
  });

  it("envoie chaque écriture locale sans qu'on le demande", async () => {
    const { repository, runtime } = setup();
    await until(() => runtime.controller.getState().lastSyncedAt !== null);
    await repository.create(makeTestCharacter({ id: "yomi" }));
    await until(async () => (await serverIds()).includes("yomi"));
  });

  it("rien ne part hors ligne, et tout part au retour du réseau", async () => {
    const { repository, environment, runtime } = setup({ online: false });
    await repository.create(makeTestCharacter({ id: "yomi" }));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await serverIds()).toEqual([]);
    expect(runtime.controller.getState().status).toBe("offline");

    environment.setOnline(true);
    await until(async () => (await serverIds()).includes("yomi"));
  });

  it("au retour sur l'application, lit ce qui a changé et prévient l'interface", async () => {
    const onRemoteChange = vi.fn();
    const { repository, environment, runtime } = setup({ onRemoteChange });
    await until(() => runtime.controller.getState().lastSyncedAt !== null);
    const other = new PgliteRemoteStore(server, ALICE);
    await other.push("character", makeTestCharacter({ id: "murrik" }));

    environment.show();
    await until(async () => (await repository.getById("murrik")) !== null);
    expect(onRemoteChange).toHaveBeenCalledWith("character");
  });

  it("stop débranche tout : plus d'abonnement ni de passe", async () => {
    const { repository, environment, runtime } = setup();
    await until(() => runtime.controller.getState().lastSyncedAt !== null);
    runtime.stop();
    expect(environment.listenerCount()).toBe(0);
    await repository.create(makeTestCharacter({ id: "yomi" }));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await serverIds()).toEqual([]);
  });
});
