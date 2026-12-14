// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Character } from "@/domain/character";
import { LocalStorageCharacterRepository } from "@/repositories/local-storage/local-storage-character-repository";
import { LocalStorageSyncStateStore } from "@/repositories/local-storage/local-storage-sync-state";
import { makeTestCharacter } from "@/test/fixtures";
import { MemoryStorage } from "@/test/memory-storage";
import { PgliteRemoteStore } from "@/test/pglite-remote-store";
import { createSupabaseTestDatabase, type SupabaseTestDatabase } from "@/test/supabase-database";
import { CHARACTER_KIND, characterSyncKind } from "./character-sync";
import type { SyncedDocument } from "./documents";
import {
  RemoteError,
  type PullCursor,
  type PullPage,
  type PushOutcome,
  type RemoteDocumentStore,
} from "./remote";
import { LocalStorageUnreadableError, syncOnce } from "./sync";

// Deux appareils (deux localStorage) et un serveur : le vrai SQL de la migration, dans PGlite, sous
// l'identité d'un compte. Les dates des fiches sont fixées : « la plus récente gagne » se vérifie
// sans dépendre de l'heure (docs/adr/0075 et 0078).

const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";
const T0 = "2026-12-01T12:00:00.000Z";
const T1 = "2026-12-01T12:05:00.000Z";
const T2 = "2026-12-01T12:10:00.000Z";
const T3 = "2026-12-01T12:15:00.000Z";
const NOW = "2026-12-11T12:00:00.000Z";
const CHARACTERS_KEY = "dnd-character-manager:v1:characters";

let server: SupabaseTestDatabase;

beforeAll(async () => {
  server = await createSupabaseTestDatabase();
});

afterAll(async () => {
  await server.db.close();
});

beforeEach(async () => {
  // Vide aussi `documents`, par la cascade.
  await server.db.exec("truncate auth.users cascade");
  await server.db.query("insert into auth.users (id) values ($1), ($2)", [ALICE, BOB]);
});

interface Device {
  storage: MemoryStorage;
  repository: LocalStorageCharacterRepository;
  state: LocalStorageSyncStateStore;
  now: () => Date;
  /** Règle l'horloge de l'appareil. Celle du serveur (PGlite) reste réelle : figer `Date` la figerait. */
  setClock(iso: string): void;
}

function device(): Device {
  const storage = new MemoryStorage();
  let clock = new Date(NOW);
  return {
    storage,
    repository: new LocalStorageCharacterRepository({ storage, now: () => clock }),
    state: new LocalStorageSyncStateStore({ storage }),
    now: () => clock,
    setClock(iso) {
      clock = new Date(iso);
    },
  };
}

const remoteFor = (sub: string): RemoteDocumentStore => new PgliteRemoteStore(server, sub);

function sync(
  d: Device,
  options: {
    sub?: string;
    remote?: RemoteDocumentStore;
    onRemoteChange?: (kind: string) => void;
  } = {},
) {
  const sub = options.sub ?? ALICE;
  return syncOnce({
    userId: sub,
    remote: options.remote ?? remoteFor(sub),
    state: d.state,
    kinds: [characterSyncKind(d.repository)],
    onRemoteChange: options.onRemoteChange,
    now: d.now,
  });
}

const character = (id: string, overrides: Partial<Character> = {}) =>
  makeTestCharacter({ id, name: id, createdAt: T0, updatedAt: T0, ...overrides });

/** Ce que le serveur détient, par identifiant. */
async function serverDocuments(sub = ALICE) {
  const { rows } = await server.as<{ id: string; data: Character; deleted_at: Date | null }>(
    sub,
    "select id, data, deleted_at from public.documents where kind = 'character' order by id",
  );
  return rows;
}

const serverDocument = async (id: string, sub = ALICE) =>
  (await serverDocuments(sub)).find((row) => row.id === id)?.data;

/** Toutes les fiches de l'appareil, supprimées comprises. */
const localAll = async (d: Device) => (await d.repository.inspectAll()).documents;
const local = async (d: Device, id: string) => (await localAll(d)).find((c) => c.id === id);

/** Écrit une fiche sur le serveur comme le ferait un autre appareil. */
async function writeOnServer<T extends SyncedDocument>(data: T, sub = ALICE) {
  await server.as(
    sub,
    `insert into public.documents (kind, id, data, updated_at, deleted_at)
     values ('character', $1, $2::jsonb, $3, $4)
     on conflict (owner_id, kind, id) do update set data = excluded.data,
       updated_at = excluded.updated_at, deleted_at = excluded.deleted_at`,
    [data.id, JSON.stringify(data), data.updatedAt, data.deletedAt ?? null],
  );
}

/** Un serveur qui délègue, avec de quoi le contrarier. */
class FlakyRemote implements RemoteDocumentStore {
  pushes = 0;
  pulls = 0;
  constructor(
    private readonly inner: RemoteDocumentStore,
    private readonly options: { failPushAt?: number; pageLimit?: number } = {},
  ) {}

  pull(kind: string, after: PullCursor | null, limit: number): Promise<PullPage> {
    this.pulls += 1;
    return this.inner.pull(kind, after, Math.min(limit, this.options.pageLimit ?? limit));
  }

  push(kind: string, document: SyncedDocument): Promise<PushOutcome> {
    this.pushes += 1;
    if (this.pushes === this.options.failPushAt) {
      return Promise.reject(new RemoteError("réseau coupé"));
    }
    return this.inner.push(kind, document);
  }

  fetch(kind: string, id: string) {
    return this.inner.fetch(kind, id);
  }
}

describe("premier envoi et second appareil", () => {
  it("envoie toutes les fiches de l'appareil, suppressions comprises", async () => {
    const a = device();
    await a.repository.create(character("yomi"));
    await a.repository.create(character("murrik"));
    await a.repository.delete("murrik");

    expect(await sync(a)).toMatchObject({ pushed: 2, invalid: 0, rejected: 0 });
    const rows = await serverDocuments();
    expect(rows.map((row) => row.id)).toEqual(["murrik", "yomi"]);
    expect(rows.find((row) => row.id === "murrik")?.deleted_at).not.toBeNull();
  });

  it("un second appareil reçoit tout sans rien renvoyer, et l'interface est prévenue une fois", async () => {
    const a = device();
    const b = device();
    await a.repository.create(character("yomi"));
    await a.repository.create(character("murrik"));
    await sync(a);

    const onRemoteChange = vi.fn();
    expect(await sync(b, { onRemoteChange })).toMatchObject({ pulled: 2, applied: 2, pushed: 0 });
    expect((await b.repository.list()).map((c) => c.id).sort()).toEqual(["murrik", "yomi"]);
    expect(onRemoteChange).toHaveBeenCalledExactlyOnceWith(CHARACTER_KIND);
  });

  it("est idempotente : relancer n'envoie rien et ne prévient pas l'interface", async () => {
    const a = device();
    await a.repository.create(character("yomi"));
    await sync(a);
    const onRemoteChange = vi.fn();
    expect(await sync(a, { onRemoteChange })).toMatchObject({ pushed: 0, applied: 0 });
    expect(await sync(a, { onRemoteChange })).toMatchObject({ pushed: 0, applied: 0 });
    expect(onRemoteChange).not.toHaveBeenCalled();
  });

  it("lit et envoie par pages", async () => {
    const a = device();
    for (const id of ["a", "b", "c", "d", "e"]) await a.repository.create(character(id));
    await sync(a);

    const b = device();
    const remote = new FlakyRemote(remoteFor(ALICE), { pageLimit: 2 });
    expect(await sync(b, { remote })).toMatchObject({ pulled: 5, applied: 5 });
    expect(remote.pulls).toBe(3);
  });
});

describe("la plus récente gagne", () => {
  it("une modification passe d'un appareil à l'autre", async () => {
    const a = device();
    const b = device();
    await a.repository.create(character("yomi"));
    await sync(a);
    await sync(b);

    await a.repository.update("yomi", { ...character("yomi"), level: 5 });
    await sync(a);
    expect(await sync(b)).toMatchObject({ applied: 1, pushed: 0 });
    expect((await b.repository.getById("yomi"))?.level).toBe(5);
  });

  it("deux appareils qui modifient la même fiche hors ligne convergent sur la plus récente", async () => {
    const a = device();
    const b = device();
    await a.repository.create(character("yomi"));
    await sync(a);
    await sync(b);

    a.setClock(T1);
    await a.repository.update("yomi", { ...character("yomi"), name: "Version A" });
    b.setClock(T2);
    await b.repository.update("yomi", { ...character("yomi"), name: "Version B" });
    await sync(a); // le serveur a T1
    await sync(b); // B lit T1, plus ancien que le sien, puis envoie T2
    await sync(a); // A reçoit T2

    expect((await serverDocument("yomi"))?.name).toBe("Version B");
    expect((await local(a, "yomi"))?.name).toBe("Version B");
    expect((await local(b, "yomi"))?.name).toBe("Version B");
  });

  it("même résultat dans l'autre ordre", async () => {
    const a = device();
    const b = device();
    await a.repository.create(character("yomi"));
    await sync(a);
    await sync(b);

    a.setClock(T1);
    await a.repository.update("yomi", { ...character("yomi"), name: "Version A" });
    b.setClock(T2);
    await b.repository.update("yomi", { ...character("yomi"), name: "Version B" });
    await sync(b); // le serveur a T2
    expect(await sync(a)).toMatchObject({ applied: 1, pushed: 0 }); // A est remplacée

    expect((await serverDocument("yomi"))?.name).toBe("Version B");
    expect((await local(a, "yomi"))?.name).toBe("Version B");
  });

  it("horloge en retard : une modification faite juste après une version reçue gagne quand même", async () => {
    const a = device();
    const b = device();
    // A avance d'une heure : sa version est datée dans le futur de B.
    await a.repository.create(character("yomi", { updatedAt: "2026-12-11T13:00:00.000Z" }));
    await sync(a);
    await sync(b);

    await b.repository.update("yomi", { ...character("yomi"), name: "Modifiée par B" });
    expect(await sync(b)).toMatchObject({ pushed: 1 });
    await sync(a);
    expect((await local(a, "yomi"))?.name).toBe("Modifiée par B");
  });
});

describe("règle a : suppression logique", () => {
  it("une suppression se propage, et une modification plus ancienne ne ressuscite pas la fiche", async () => {
    const a = device();
    const b = device();
    const c = device();
    await a.repository.create(character("yomi"));
    await sync(a);
    await sync(b);
    await sync(c);

    c.setClock(T2);
    await c.repository.update("yomi", { ...character("yomi"), name: "Modifiée hors ligne" });
    a.setClock(T3);
    await a.repository.delete("yomi");
    await sync(a);
    await sync(c); // la suppression, plus récente, gagne sur la modification de C
    await sync(b);

    for (const d of [a, b, c]) {
      expect(await d.repository.getById("yomi")).toBeNull();
      expect((await local(d, "yomi"))?.deletedAt).toBe(T3);
    }
    expect((await serverDocuments())[0]?.deleted_at?.toISOString()).toBe(T3);
  });

  it("une fiche absente de l'appareil n'est jamais supprimée du serveur", async () => {
    const a = device();
    await a.repository.create(character("yomi"));
    await a.repository.create(character("murrik"));
    await sync(a);

    a.storage.removeItem(CHARACTERS_KEY);
    await sync(a);
    expect((await serverDocuments()).map((row) => [row.id, row.deleted_at])).toEqual([
      ["murrik", null],
      ["yomi", null],
    ]);
  });
});

describe("règle b : une version reçue est écrite telle quelle", () => {
  it("garde la date du serveur, et n'est pas renvoyée", async () => {
    const a = device();
    const b = device();
    await a.repository.create(character("yomi", { updatedAt: T1 }));
    await sync(a);

    await sync(b);
    expect((await b.repository.getById("yomi"))?.updatedAt).toBe(T1);
    expect(await sync(b)).toMatchObject({ pushed: 0 });
  });

  it("une version reçue plus ancienne ne remplace pas la locale, qui part ensuite", async () => {
    const a = device();
    await writeOnServer(character("yomi", { name: "Serveur", updatedAt: T1 }));
    await a.repository.create(character("yomi", { name: "Appareil", updatedAt: T2 }));

    expect(await sync(a)).toMatchObject({ applied: 0, pushed: 1 });
    expect((await serverDocument("yomi"))?.name).toBe("Appareil");
  });
});

describe("règle c : champs inconnus et même date", () => {
  it("garde de bout en bout les champs qu'une version plus récente de l'application a ajoutés", async () => {
    const b = device();
    await writeOnServer({
      ...character("yomi"),
      futureField: { nested: true },
      hitPoints: { current: 10, temporary: 0, futureHitPointField: 3 },
    });

    await sync(b);
    const received = await b.repository.getById("yomi");
    expect(received).toMatchObject({ futureField: { nested: true } });

    // B, version plus ancienne, modifie la fiche et la renvoie : rien n'est amputé.
    await b.repository.update("yomi", { ...received!, level: 4 });
    await sync(b);
    expect(await serverDocument("yomi")).toMatchObject({
      level: 4,
      futureField: { nested: true },
      hitPoints: { futureHitPointField: 3 },
    });
  });

  it("à date égale et contenu différent, la version du serveur répare la copie de l'appareil", async () => {
    const a = device();
    const b = device();
    await a.repository.create(character("yomi", { name: "Intacte" }));
    await sync(a);
    await sync(b);

    // Copie abîmée sur B, même date (une ancienne version de l'application, par exemple).
    const damaged = { ...character("yomi"), name: "Abîmée" };
    b.storage.setItem(CHARACTERS_KEY, JSON.stringify({ schemaVersion: 6, data: [damaged] }));
    const onRemoteChange = vi.fn();
    expect(await sync(b, { onRemoteChange })).toMatchObject({ applied: 1, pushed: 0 });
    expect(onRemoteChange).toHaveBeenCalledOnce();
    expect((await b.repository.getById("yomi"))?.name).toBe("Intacte");
  });
});

describe("règle d : l'import", () => {
  it("une sauvegarde plus ancienne restaurée sur un appareil gagne sur tous les appareils", async () => {
    const a = device();
    const b = device();
    const backup = character("yomi", { name: "Sauvegarde", updatedAt: T0 });
    await a.repository.create(backup);
    await sync(a);
    await sync(b);
    a.setClock(T1);
    await a.repository.update("yomi", { ...backup, name: "Incident" });
    await sync(a);
    await sync(b);
    expect((await b.repository.getById("yomi"))?.name).toBe("Incident");

    await b.repository.upsertMany([backup]);
    expect(await sync(b)).toMatchObject({ pushed: 1 });
    await sync(a);
    expect((await a.repository.getById("yomi"))?.name).toBe("Sauvegarde");
    expect((await serverDocument("yomi"))?.name).toBe("Sauvegarde");
  });
});

describe("envoi ignoré par le serveur (docs/adr/0078)", () => {
  it("relit le document et l'applique, même quand le curseur l'a déjà dépassé", async () => {
    const a = device();
    await writeOnServer(character("yomi", { name: "Serveur", updatedAt: T2 }));
    // Le curseur de A est au-delà de la version du serveur (une écriture lente validée tard).
    await a.state.setCursor(ALICE, CHARACTER_KIND, { syncedAt: "2999-01-01T00:00:00Z", id: "" });
    a.storage.setItem(
      CHARACTERS_KEY,
      JSON.stringify({
        schemaVersion: 6,
        data: [character("yomi", { name: "Appareil", updatedAt: T1 })],
      }),
    );

    const onRemoteChange = vi.fn();
    expect(await sync(a, { onRemoteChange })).toMatchObject({ pushed: 0, applied: 1 });
    expect((await local(a, "yomi"))?.name).toBe("Serveur");
    expect(onRemoteChange).toHaveBeenCalledOnce();
    // Convergé : rien ne repart.
    expect(await sync(a)).toMatchObject({ pushed: 0, applied: 0 });
  });
});

describe("relecture des dernières écritures du serveur (docs/adr/0079)", () => {
  const LATER = "2026-12-11T12:00:06.000Z"; // plus de PULL_OVERLAP_MS après NOW
  const LATER_STILL = "2026-12-11T12:00:12.000Z";

  it("cesse une fois la position stabilisée : un envoi groupé n'est pas relu sans fin", async () => {
    const a = device();
    const b = device();
    for (const id of ["a", "b", "c"]) await a.repository.create(character(id));
    await sync(a);

    expect(await sync(b)).toMatchObject({ pulled: 3, applied: 3 });
    // Trop tôt pour conclure : une écriture lente peut encore apparaître.
    expect(await sync(b)).toMatchObject({ pulled: 3, applied: 0 });
    b.setClock(LATER);
    expect(await sync(b)).toMatchObject({ pulled: 3, applied: 0 });
    expect(await sync(b)).toMatchObject({ pulled: 0 });
    b.setClock(LATER_STILL);
    expect(await sync(b)).toMatchObject({ pulled: 0 });

    // Une nouvelle écriture arrive toujours, et la position n'est plus stabilisée.
    await a.repository.update("a", { ...character("a"), level: 7 });
    await sync(a);
    expect(await sync(b)).toMatchObject({ applied: 1 });
    expect((await b.repository.getById("a"))?.level).toBe(7);
    expect((await b.state.getCursor(ALICE, CHARACTER_KIND))?.settled).toBeUndefined();
  });

  it("une écriture lente, apparue derrière la position gardée, arrive avant la stabilisation", async () => {
    const b = device();
    await writeOnServer(character("rapide"));
    await sync(b);

    // Validée après « rapide », mais horodatée une seconde avant : le serveur la date au début de
    // sa transaction. Le déclencheur, qui pose l'heure, est écarté le temps de la simuler.
    await server.db.exec("alter table public.documents disable trigger documents_guard");
    await server.db.query(
      `insert into public.documents (owner_id, kind, id, data, updated_at, synced_at)
       select owner_id, kind, 'lente', jsonb_set(data, '{id}', '"lente"'), updated_at,
         synced_at - interval '1 second'
       from public.documents where id = 'rapide'`,
    );
    await server.db.exec("alter table public.documents enable trigger documents_guard");

    b.setClock(LATER);
    expect(await sync(b)).toMatchObject({ applied: 1 });
    expect(await local(b, "lente")).toBeDefined();
    expect(await sync(b)).toMatchObject({ pulled: 0 });
  });

  it("stabilise aussi une position gardée par une version précédente de l'application", async () => {
    const b = device();
    await writeOnServer(character("yomi"));
    await sync(b);
    const { syncedAt, id } = (await b.state.getCursor(ALICE, CHARACTER_KIND))!;
    await b.state.setCursor(ALICE, CHARACTER_KIND, { syncedAt, id });

    expect(await sync(b)).toMatchObject({ pulled: 1 });
    b.setClock(LATER);
    expect(await sync(b)).toMatchObject({ pulled: 1 });
    expect(await sync(b)).toMatchObject({ pulled: 0 });
  });
});

describe("garde-fous", () => {
  it("stockage local illisible : ni lecture ni envoi, et rien n'est écrit par-dessus", async () => {
    await writeOnServer(character("yomi"));
    const a = device();
    const unreadable = JSON.stringify({ schemaVersion: 99, data: [{ id: "futur" }] });
    a.storage.setItem(CHARACTERS_KEY, unreadable);

    await expect(sync(a)).rejects.toThrow(LocalStorageUnreadableError);
    expect(a.storage.getItem(CHARACTERS_KEY)).toBe(unreadable);
    expect((await serverDocuments()).map((row) => row.id)).toEqual(["yomi"]);
  });

  it("un document refusé par le serveur est écarté sans bloquer les autres, compté tant qu'il l'est, puis repart une fois modifié", async () => {
    const a = device();
    await a.repository.create(character("yomi"));
    await a.repository.create(character("big", { notes: "x".repeat(1_200_000) }));

    expect(await sync(a)).toMatchObject({ pushed: 1, rejected: 1 });
    expect((await serverDocuments()).map((row) => row.id)).toEqual(["yomi"]);
    // La même version ne repart pas à chaque passe, mais reste comptée comme écartée.
    expect(await sync(a)).toMatchObject({ pushed: 0, rejected: 1 });

    await a.repository.update("big", { ...character("big"), notes: "Raccourcies" });
    expect(await sync(a)).toMatchObject({ pushed: 1, rejected: 0 });
  });

  it("un document reçu illisible est écarté sans bloquer les autres, puis arrive une fois lisible", async () => {
    await writeOnServer(character("yomi"));
    await writeOnServer({ ...character("futur"), level: 99 }); // illisible pour cette version
    const b = device();

    expect(await sync(b)).toMatchObject({ applied: 1, invalid: 1 });
    expect(await local(b, "futur")).toBeUndefined();
    // Toujours compté tant qu'il reste illisible, sans relire toute la table.
    expect(await sync(b)).toMatchObject({ applied: 0, invalid: 1 });

    await writeOnServer({ ...character("futur"), level: 9, updatedAt: T1 });
    expect(await sync(b)).toMatchObject({ applied: 1, invalid: 0 });
    expect((await b.repository.getById("futur"))?.level).toBe(9);
    expect(await sync(b)).toMatchObject({ invalid: 0 });
  });

  it("une passe interrompue reprend sans rien dupliquer", async () => {
    const a = device();
    for (const id of ["a", "b", "c"]) await a.repository.create(character(id));
    const remote = new FlakyRemote(remoteFor(ALICE), { failPushAt: 2 });

    await expect(sync(a, { remote })).rejects.toThrow(RemoteError);
    expect(await serverDocuments()).toHaveLength(1);
    expect(await sync(a, { remote })).toMatchObject({ pushed: 2 });
    expect((await serverDocuments()).map((row) => row.id)).toEqual(["a", "b", "c"]);
  });

  it("une passe qui échoue après avoir reçu des versions prévient quand même l'interface", async () => {
    const a = device();
    const b = device();
    await a.repository.create(character("yomi"));
    await sync(a);
    await b.repository.create(character("murrik"));
    const onRemoteChange = vi.fn();

    await expect(
      sync(b, { remote: new FlakyRemote(remoteFor(ALICE), { failPushAt: 1 }), onRemoteChange }),
    ).rejects.toThrow(RemoteError);
    expect(await b.repository.getById("yomi")).not.toBeNull();
    expect(onRemoteChange).toHaveBeenCalledOnce();
  });
});

describe("comptes", () => {
  it("l'état est propre à chaque compte : un autre compte reçoit tout, et ne voit pas le premier", async () => {
    const a = device();
    await a.repository.create(character("yomi"));
    await sync(a, { sub: ALICE });

    expect(await sync(a, { sub: BOB })).toMatchObject({ pushed: 1 });
    expect((await serverDocuments(BOB)).map((row) => row.id)).toEqual(["yomi"]);
    expect(await sync(a, { sub: ALICE })).toMatchObject({ pushed: 0, applied: 0 });
  });
});
