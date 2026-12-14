// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthError } from "@/lib/auth/auth-service";
import { LocalStorageCharacterRepository } from "@/repositories/local-storage/local-storage-character-repository";
import { LocalStorageSpellRepository } from "@/repositories/local-storage/local-storage-spell-repository";
import { LocalStorageSyncStateStore } from "@/repositories/local-storage/local-storage-sync-state";
import { FakeAuthService } from "@/test/fake-auth-service";
import { makeTestCharacter, makeTestSpell } from "@/test/fixtures";
import { MemoryStorage } from "@/test/memory-storage";
import { AccountSync, type AccountState } from "./account-sync";
import type { SyncedDocument } from "./documents";
import {
  serverTimeKey,
  type PullCursor,
  type PullPage,
  type PushOutcome,
  type RemoteDocumentStore,
  type RemoteRow,
} from "./remote";
import type { SyncEnvironment } from "./start-sync";

const ALICE = "alice@example.com";
const BOB = "bob@example.com";

type Row = RemoteRow & { kind: string };

/** Un serveur en mémoire, par compte : ce qu'on lui a envoyé, et ce qu'il rend à la lecture. */
class MemoryServer {
  private readonly rows = new Map<string, Row[]>();
  private clock = Date.parse("2026-12-11T12:00:00.000Z");
  readonly calls: string[] = [];

  write(userId: string, document: SyncedDocument, kind = "character") {
    const rows = (this.rows.get(userId) ?? []).filter(
      (row) => row.id !== document.id || row.kind !== kind,
    );
    this.clock += 1;
    rows.push({
      id: document.id,
      kind,
      data: document,
      syncedAt: new Date(this.clock).toISOString(),
    });
    this.rows.set(userId, rows);
  }

  ids(userId: string) {
    return (this.rows.get(userId) ?? []).map((row) => row.id).sort();
  }

  storeFor(userId: string): RemoteDocumentStore {
    return {
      pull: async (kind: string, after: PullCursor | null, limit: number): Promise<PullPage> => {
        this.calls.push(`pull ${userId}`);
        const rows = (this.rows.get(userId) ?? [])
          .filter(
            (row) =>
              row.kind === kind &&
              (!after ||
                serverTimeKey(row.syncedAt) > serverTimeKey(after.syncedAt) ||
                (row.syncedAt === after.syncedAt && row.id > after.id)),
          )
          .sort((a, b) => serverTimeKey(a.syncedAt) - serverTimeKey(b.syncedAt));
        return { rows: rows.slice(0, limit), hasMore: rows.length > limit };
      },
      push: async (kind: string, document: SyncedDocument): Promise<PushOutcome> => {
        this.calls.push(`push ${userId} ${document.id}`);
        this.write(userId, document, kind);
        return "applied";
      },
      fetch: async (kind: string, id: string) =>
        (this.rows.get(userId) ?? []).find((row) => row.kind === kind && row.id === id) ?? null,
    };
  }
}

const environment: SyncEnvironment = {
  isOnline: () => true,
  onOnlineChange: () => () => {},
  onVisible: () => () => {},
};

let storage: MemoryStorage;
let characters: LocalStorageCharacterRepository;
let spells: LocalStorageSpellRepository;
let state: LocalStorageSyncStateStore;
let server: MemoryServer;
let stops: (() => void)[];

beforeEach(() => {
  storage = new MemoryStorage();
  characters = new LocalStorageCharacterRepository({ storage });
  spells = new LocalStorageSpellRepository({ storage });
  state = new LocalStorageSyncStateStore({ storage });
  server = new MemoryServer();
  stops = [];
});

afterEach(() => {
  for (const stop of stops.splice(0)) stop();
});

function setup(auth: FakeAuthService, onRemoteChange = vi.fn()) {
  const makeRemote = vi.fn((userId: string) => server.storeFor(userId));
  const account = new AccountSync({
    auth,
    characters,
    spells,
    state,
    makeRemote,
    env: environment,
    onRemoteChange,
    controller: { debounceMs: 10, retryBaseMs: 10 },
  });
  stops.push(account.start());
  return { account, makeRemote, onRemoteChange };
}

const signedIn = (email: string) =>
  new FakeAuthService({
    accounts: [ALICE, BOB],
    session: { user: { id: `user-${email}`, email } },
  });

const until = async (check: () => boolean | Promise<boolean>) =>
  vi.waitFor(async () => expect(await check()).toBe(true), { timeout: 2_000, interval: 5 });

const statusOf = (account: AccountSync) => account.getState().status;

const synced = (account: AccountSync) => {
  const current: AccountState = account.getState();
  return current.status === "signed-in" && current.sync.lastSyncedAt !== null;
};

/** Laisse passer le regroupement et une passe éventuelle. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 60));

describe("AccountSync (#242)", () => {
  it("sans session : déconnecté, et rien ne passe par le serveur", async () => {
    const { account, makeRemote } = setup(new FakeAuthService({ accounts: [ALICE] }));
    await until(() => statusOf(account) === "signed-out");
    expect(makeRemote).not.toHaveBeenCalled();
  });

  it("appareil vide : la synchronisation démarre sans question et reçoit les fiches du compte", async () => {
    server.write(`user-${ALICE}`, makeTestCharacter({ id: "yomi" }));
    const { account, onRemoteChange } = setup(signedIn(ALICE));

    await until(() => synced(account));
    expect(await characters.getById("yomi")).not.toBeNull();
    expect(onRemoteChange).toHaveBeenCalledWith("character");
    expect(await state.consentedKinds(`user-${ALICE}`)).toEqual(new Set(["character", "spell"]));
  });

  it("appareil avec des fiches : rien ne part ni n'arrive avant l'accord", async () => {
    await characters.create(makeTestCharacter({ id: "yomi" }));
    await characters.create(makeTestCharacter({ id: "murrik" }));
    server.write(`user-${ALICE}`, makeTestCharacter({ id: "sel" }));
    const { account, makeRemote } = setup(signedIn(ALICE));

    await until(() => statusOf(account) === "consent");
    expect(account.getState()).toMatchObject({
      localCounts: { character: 2 },
      otherAccount: false,
    });
    await characters.create(makeTestCharacter({ id: "pendant" }));
    await settle();
    expect(makeRemote).not.toHaveBeenCalled();
    expect(server.calls).toEqual([]);
    expect(await characters.getById("sel")).toBeNull();

    await account.grantConsent();
    await until(() => synced(account));
    expect(server.ids(`user-${ALICE}`)).toEqual(["murrik", "pendant", "sel", "yomi"]);
    expect(await characters.getById("sel")).not.toBeNull();
  });

  it("l'accord est retenu pour ce compte : se reconnecter ne redemande rien", async () => {
    await characters.create(makeTestCharacter({ id: "yomi" }));
    const auth = signedIn(ALICE);
    const { account } = setup(auth);
    await until(() => statusOf(account) === "consent");
    await account.grantConsent();
    await until(() => synced(account));

    await account.signOut();
    expect(statusOf(account)).toBe("signed-out");
    await auth.verifyCode(ALICE, FakeAuthService.VALID_CODE);
    await until(() => synced(account));
  });

  it("signale un appareil qui a déjà servi avec un autre compte", async () => {
    await characters.create(makeTestCharacter({ id: "yomi" }));
    await state.grantConsent(`user-${ALICE}`, ["character", "spell"]);
    const { account } = setup(signedIn(BOB));

    await until(() => statusOf(account) === "consent");
    expect(account.getState()).toMatchObject({ localCounts: { character: 1 }, otherAccount: true });
  });

  it("refuser déconnecte, sans retenir d'accord ni rien envoyer", async () => {
    await characters.create(makeTestCharacter({ id: "yomi" }));
    const auth = signedIn(ALICE);
    const { account, makeRemote } = setup(auth);
    await until(() => statusOf(account) === "consent");

    await account.signOut();
    expect(statusOf(account)).toBe("signed-out");
    expect(await auth.getSession()).toBeNull();
    expect(await state.consentedKinds(`user-${ALICE}`)).toEqual(new Set());
    expect(makeRemote).not.toHaveBeenCalled();

    // La question revient à la connexion suivante.
    await auth.verifyCode(ALICE, FakeAuthService.VALID_CODE);
    await until(() => statusOf(account) === "consent");
  });

  it("chaque écriture locale part ; après la déconnexion, plus rien ne part", async () => {
    const { account } = setup(signedIn(ALICE));
    await until(() => synced(account));

    await characters.create(makeTestCharacter({ id: "yomi" }));
    await until(() => server.ids(`user-${ALICE}`).includes("yomi"));

    await account.signOut();
    await characters.create(makeTestCharacter({ id: "murrik" }));
    await settle();
    expect(server.ids(`user-${ALICE}`)).toEqual(["yomi"]);
  });

  it("une déconnexion qui échoue laisse la synchronisation en marche", async () => {
    const auth = signedIn(ALICE);
    const { account } = setup(auth);
    await until(() => synced(account));
    auth.failNext("signOut", new AuthError("offline", "Failed to fetch"));

    await expect(account.signOut()).rejects.toThrow(AuthError);
    expect(statusOf(account)).toBe("signed-in");
    await characters.create(makeTestCharacter({ id: "yomi" }));
    await until(() => server.ids(`user-${ALICE}`).includes("yomi"));
  });

  it("une nouvelle session du même compte ne relance pas la synchronisation", async () => {
    const auth = signedIn(ALICE);
    const { account, makeRemote } = setup(auth);
    await until(() => synced(account));

    await auth.verifyCode(ALICE, FakeAuthService.VALID_CODE);
    await settle();
    expect(makeRemote).toHaveBeenCalledOnce();
  });

  it("les sorts se synchronisent aussi : reçus à la connexion, envoyés à chaque écriture", async () => {
    server.write(
      `user-${ALICE}`,
      { ...makeTestSpell({ id: "soin" }), updatedAt: "2026-12-10T00:00:00.000Z" },
      "spell",
    );
    const { account, onRemoteChange } = setup(signedIn(ALICE));
    await until(() => synced(account));
    expect(await spells.getById("soin")).not.toBeNull();
    expect(onRemoteChange).toHaveBeenCalledExactlyOnceWith("spell");

    await spells.upsertMany([makeTestSpell({ id: "aide" })]);
    await until(() => server.ids(`user-${ALICE}`).includes("aide"));
  });

  it("appareil déjà connecté avant les sorts : rien ne passe, personnages compris, avant l'accord", async () => {
    const user = `user-${ALICE}`;
    await state.grantConsent(user, ["character"]);
    await spells.upsertMany([makeTestSpell({ id: "soin" })]);
    server.write(user, makeTestCharacter({ id: "yomi" }));
    const { account, makeRemote } = setup(signedIn(ALICE));

    await until(() => statusOf(account) === "consent");
    expect(account.getState()).toMatchObject({ localCounts: { spell: 1 }, alreadySyncing: true });
    await settle();
    expect(makeRemote).not.toHaveBeenCalled();

    await account.grantConsent();
    await until(() => synced(account));
    expect(server.ids(user)).toEqual(["soin", "yomi"]);
    expect(await characters.getById("yomi")).not.toBeNull();
  });

  it("le démontage arrête tout : plus de passe après une écriture locale", async () => {
    const { account } = setup(signedIn(ALICE));
    await until(() => synced(account));
    for (const stop of stops.splice(0)) stop();

    await characters.create(makeTestCharacter({ id: "yomi" }));
    await settle();
    expect(server.ids(`user-${ALICE}`)).toEqual([]);
  });
});
