// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createSupabaseTestDatabase, type SupabaseTestDatabase } from "@/test/supabase-database";

// Teste la migration `*_documents.sql` (ADR 0076, règles de l'ADR 0075) sur un vrai Postgres
// (PGlite), avec les rôles et `auth.uid()` que Supabase fournit : le contrôle d'accès ne se vérifie
// pas en lisant du SQL. Chaque requête d'un compte passe par SET ROLE authenticated, comme l'API.

const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";
const YOMI = "demo-24e342a7-0344-461a-906c-857cb0ad4805";
const MURRIK = "demo-d218e261-48bf-4821-9c39-478d01decef2";
const T0 = "2026-12-10T12:00:00.000Z";
const T1 = "2026-12-10T12:05:00.000Z";
const T2 = "2026-12-10T12:10:00.000Z";

let server: SupabaseTestDatabase;
let db: SupabaseTestDatabase["db"];
const as: SupabaseTestDatabase["as"] = (...args) => server.as(...args);

beforeAll(async () => {
  server = await createSupabaseTestDatabase();
  db = server.db;
});

afterAll(async () => {
  await db.close();
});

beforeEach(async () => {
  // Vide aussi `documents`, par la cascade.
  await db.exec("truncate auth.users cascade");
  await db.query("insert into auth.users (id) values ($1), ($2)", [ALICE, BOB]);
});

interface DocumentRow {
  kind: string;
  id: string;
  data: string;
  updated_at: string;
  deleted_at: string | null;
}

/** Un document comme l'enverrait l'application : colonnes et document concordent. */
function document(
  id: string,
  options: {
    kind?: string;
    updatedAt?: string;
    deletedAt?: string | null;
    fields?: Record<string, unknown>;
  } = {},
): DocumentRow {
  const { kind = "character", updatedAt = T0, deletedAt = null, fields = {} } = options;
  const data = {
    id,
    name: "Yomi Tsuki",
    ...fields,
    updatedAt,
    ...(deletedAt ? { deletedAt } : {}),
  };
  return { kind, id, data: JSON.stringify(data), updated_at: updatedAt, deleted_at: deletedAt };
}

const INSERT = `insert into public.documents (kind, id, data, updated_at, deleted_at)
  values ($1, $2, $3::jsonb, $4, $5)`;
// L'envoi de l'application : un upsert qui recopie toutes les colonnes, `synced_at` compris, pour
// montrer que le serveur l'écrase.
const UPSERT = `${INSERT}
  on conflict (owner_id, kind, id) do update set data = excluded.data,
    updated_at = excluded.updated_at, deleted_at = excluded.deleted_at,
    synced_at = excluded.synced_at`;

const params = (d: DocumentRow) => [d.kind, d.id, d.data, d.updated_at, d.deleted_at];
const save = (sub: string, d: DocumentRow) => as(sub, UPSERT, params(d));

// Un alias et non une interface : `as<T>` attend un type à signature d'index (`Row`).
type StoredRow = {
  owner_id: string;
  kind: string;
  id: string;
  data: { name: string; updatedAt: string };
  updated_at: Date;
  deleted_at: Date | null;
  synced_at: Date;
};

const stored = async (sub: string, id: string, kind = "character") =>
  (
    await as<StoredRow>(sub, "select * from public.documents where kind = $1 and id = $2", [
      kind,
      id,
    ])
  ).rows[0];

/**
 * Attend que l'horloge du serveur avance. Celle de PGlite s'arrête à la milliseconde : sans cette
 * attente, deux écritures successives reçoivent souvent le même `synced_at`.
 */
async function nextServerTick() {
  const now = async () =>
    (await db.query<{ now: Date }>("select clock_timestamp() as now")).rows[0]!.now.getTime();
  const start = await now();
  while ((await now()) <= start);
}

describe("accès", () => {
  it("un visiteur non connecté ne lit ni n'écrit", async () => {
    await save(ALICE, document(YOMI));
    await expect(as(null, "select * from public.documents")).rejects.toThrow(/permission denied/i);
    await expect(as(null, INSERT, params(document(MURRIK)))).rejects.toThrow(/permission denied/i);
    await expect(
      as(null, "update public.documents set updated_at = updated_at where id = $1", [YOMI]),
    ).rejects.toThrow(/permission denied/i);
  });

  it("un visiteur ne peut pas appeler la fonction de lecture", async () => {
    await expect(
      as(null, "select private.can_read_document($1, 'character', $2)", [ALICE, YOMI]),
    ).rejects.toThrow(/permission denied/i);
  });

  it("un compte lit ses documents, et seulement les siens", async () => {
    await save(ALICE, document(YOMI));
    await save(BOB, document(MURRIK));
    expect((await as(ALICE, "select id from public.documents")).rows).toEqual([{ id: YOMI }]);
    expect((await as(BOB, "select id from public.documents")).rows).toEqual([{ id: MURRIK }]);
  });

  it("le propriétaire vient de la session quand l'application ne le donne pas", async () => {
    await as(ALICE, INSERT, params(document(YOMI)));
    const { rows } = await db.query<{ owner_id: string }>("select owner_id from public.documents");
    expect(rows).toEqual([{ owner_id: ALICE }]);
  });

  it("refuse d'écrire un document au nom d'un autre compte", async () => {
    const d = document(YOMI);
    await expect(
      as(
        BOB,
        `insert into public.documents (owner_id, kind, id, data, updated_at)
         values ($1, $2, $3, $4::jsonb, $5)`,
        [ALICE, d.kind, d.id, d.data, d.updated_at],
      ),
    ).rejects.toThrow(/row-level security/i);
  });

  it("ne laisse pas modifier les documents d'un autre compte", async () => {
    await save(ALICE, document(YOMI));
    const newer = document(YOMI, { updatedAt: T1, fields: { name: "Volé" } });
    const update = await as(
      BOB,
      "update public.documents set data = $2::jsonb, updated_at = $3 where id = $1",
      [YOMI, newer.data, newer.updated_at],
    );
    expect(update.affectedRows).toBe(0);
    expect((await stored(ALICE, YOMI))?.data.name).toBe("Yomi Tsuki");
  });

  it("un même identifiant existe pour deux comptes sans qu'ils se gênent", async () => {
    // Les personnages de démo ont des identifiants fixes : deux comptes qui chargent la démo ont
    // les mêmes. L'upsert de Bob crée son propre document, il ne touche pas celui d'Alice.
    await save(ALICE, document(YOMI, { updatedAt: T0 }));
    await save(BOB, document(YOMI, { updatedAt: T2, fields: { name: "Yomi de Bob" } }));
    expect((await stored(ALICE, YOMI))?.data.name).toBe("Yomi Tsuki");
    expect((await stored(BOB, YOMI))?.data.name).toBe("Yomi de Bob");
  });

  it("un même identifiant existe pour deux sortes d'un même compte", async () => {
    await save(ALICE, document("fireball", { kind: "character", fields: { name: "Personnage" } }));
    await save(ALICE, document("fireball", { kind: "spell", fields: { name: "Boule de feu" } }));
    const { rows } = await as(ALICE, "select kind, id from public.documents order by kind");
    expect(rows).toEqual([
      { kind: "character", id: "fireball" },
      { kind: "spell", id: "fireball" },
    ]);
  });

  it("aucune suppression définitive par l'API, même par le propriétaire", async () => {
    await save(ALICE, document(YOMI));
    await expect(as(ALICE, "delete from public.documents where id = $1", [YOMI])).rejects.toThrow(
      /permission denied/i,
    );
    expect(await stored(ALICE, YOMI)).toBeDefined();
  });

  it("supprimer le compte supprime ses documents, et seulement les siens", async () => {
    await save(ALICE, document(YOMI));
    await save(ALICE, document("fireball", { kind: "spell" }));
    await save(BOB, document(MURRIK));
    await db.query("delete from auth.users where id = $1", [ALICE]);
    const { rows } = await db.query("select owner_id, id from public.documents");
    expect(rows).toEqual([{ owner_id: BOB, id: MURRIK }]);
  });
});

describe("la plus récente gagne (côté serveur)", () => {
  it("une écriture plus récente remplace le document", async () => {
    await save(ALICE, document(YOMI, { updatedAt: T0 }));
    await save(ALICE, document(YOMI, { updatedAt: T1, fields: { name: "Yomi, niveau 5" } }));
    const row = await stored(ALICE, YOMI);
    expect(row?.data.name).toBe("Yomi, niveau 5");
    expect(row?.updated_at.toISOString()).toBe(T1);
  });

  it("une écriture plus ancienne est ignorée, sans erreur", async () => {
    await save(ALICE, document(YOMI, { updatedAt: T1 }));
    const older = document(YOMI, { updatedAt: T0, fields: { name: "Ancienne" } });
    const result = await save(ALICE, older);
    expect(result.affectedRows).toBe(0);
    expect((await stored(ALICE, YOMI))?.data.name).toBe("Yomi Tsuki");
  });

  it("une écriture de même date est ignorée aussi : la version du serveur reste", async () => {
    await save(ALICE, document(YOMI, { updatedAt: T1 }));
    const before = await stored(ALICE, YOMI);
    // Une écriture appliquée à tort recevrait une autre heure : sans attente, elle passerait inaperçue.
    await nextServerTick();
    await save(ALICE, document(YOMI, { updatedAt: T1, fields: { name: "Même date" } }));
    const after = await stored(ALICE, YOMI);
    expect(after?.data.name).toBe("Yomi Tsuki");
    expect(after?.synced_at).toEqual(before?.synced_at);
  });

  it("une mise à jour directe plus ancienne ne touche aucune ligne", async () => {
    await save(ALICE, document(YOMI, { updatedAt: T1 }));
    const older = document(YOMI, { updatedAt: T0, fields: { name: "Ancienne" } });
    const result = await as(
      ALICE,
      "update public.documents set data = $2::jsonb, updated_at = $3 where id = $1",
      [YOMI, older.data, older.updated_at],
    );
    expect(result.affectedRows).toBe(0);
  });

  it("une suppression logique plus récente est gardée, une écriture plus ancienne ne la défait pas", async () => {
    await save(ALICE, document(YOMI, { updatedAt: T0 }));
    await save(ALICE, document(YOMI, { updatedAt: T1, deletedAt: T1 }));
    await save(ALICE, document(YOMI, { updatedAt: T0 }));
    const row = await stored(ALICE, YOMI);
    expect(row?.deleted_at?.toISOString()).toBe(T1);
    // La ligne supprimée garde son document entier : la suppression reste récupérable.
    expect(row?.data.name).toBe("Yomi Tsuki");
  });

  it("un document supprimé est rétabli par une écriture encore plus récente", async () => {
    await save(ALICE, document(YOMI, { updatedAt: T1, deletedAt: T1 }));
    await save(ALICE, document(YOMI, { updatedAt: T2 }));
    expect((await stored(ALICE, YOMI))?.deleted_at).toBeNull();
  });
});

describe("clé immuable", () => {
  it("le propriétaire d'un document ne change jamais", async () => {
    await save(BOB, document(MURRIK));
    // Deux garde-fous : le déclencheur refuse (il passe en premier), et sans lui la politique
    // d'écriture (with check) refuserait aussi.
    await expect(
      as(BOB, "update public.documents set owner_id = $1 where id = $2", [ALICE, MURRIK]),
    ).rejects.toThrow(/propriétaire/);
    await db.exec("alter table public.documents disable trigger documents_guard");
    try {
      await expect(
        as(BOB, "update public.documents set owner_id = $1 where id = $2", [ALICE, MURRIK]),
      ).rejects.toThrow(/row-level security/i);
    } finally {
      await db.exec("alter table public.documents enable trigger documents_guard");
    }
  });

  it("la sorte d'un document ne change jamais", async () => {
    await save(ALICE, document(YOMI));
    await expect(
      as(ALICE, "update public.documents set kind = 'spell' where id = $1", [YOMI]),
    ).rejects.toThrow(/sorte/);
  });

  it("l'identifiant d'un document ne change jamais", async () => {
    await save(ALICE, document(YOMI));
    const renamed = document(MURRIK, { updatedAt: T1 });
    await expect(
      as(
        ALICE,
        "update public.documents set id = $2, data = $3::jsonb, updated_at = $4 where id = $1",
        [YOMI, renamed.id, renamed.data, renamed.updated_at],
      ),
    ).rejects.toThrow(/identifiant/);
  });
});

describe("horloge du serveur (synced_at)", () => {
  it("est posée par le serveur, même si le client en envoie une", async () => {
    const d = document(YOMI);
    await as(
      ALICE,
      `insert into public.documents (kind, id, data, updated_at, synced_at)
       values ($1, $2, $3::jsonb, $4, '2000-01-01T00:00:00Z')`,
      [d.kind, d.id, d.data, d.updated_at],
    );
    expect((await stored(ALICE, YOMI))?.synced_at.getFullYear()).toBeGreaterThanOrEqual(2026);

    // Par une mise à jour aussi.
    const newer = document(YOMI, { updatedAt: T1 });
    await as(
      ALICE,
      `update public.documents set data = $2::jsonb, updated_at = $3,
         synced_at = '2000-01-01T00:00:00Z' where id = $1`,
      [YOMI, newer.data, newer.updated_at],
    );
    expect((await stored(ALICE, YOMI))?.synced_at.getFullYear()).toBeGreaterThanOrEqual(2026);
  });

  it("avance à chaque écriture appliquée, pas à une écriture ignorée", async () => {
    await save(ALICE, document(YOMI, { updatedAt: T0 }));
    const first = (await stored(ALICE, YOMI))?.synced_at.getTime() ?? 0;
    await nextServerTick();
    await save(ALICE, document(YOMI, { updatedAt: T1 }));
    const second = (await stored(ALICE, YOMI))?.synced_at.getTime() ?? 0;
    await nextServerTick();
    await save(ALICE, document(YOMI, { updatedAt: T0 }));
    const third = (await stored(ALICE, YOMI))?.synced_at.getTime() ?? 0;
    expect(second).toBeGreaterThan(first);
    expect(third).toBe(second);
  });

  it("permet la lecture incrémentale par sorte, avec le curseur (synced_at, id)", async () => {
    const pull = async (kind: string, after: { syncedAt: Date; id: string } | null) =>
      (
        await as<{ id: string; synced_at: Date }>(
          ALICE,
          `select id, synced_at from public.documents
           where kind = $1 and ($2::timestamptz is null or (synced_at, id) > ($2, $3))
           order by synced_at, id`,
          [kind, after?.syncedAt ?? null, after?.id ?? null],
        )
      ).rows;

    await save(ALICE, document(YOMI));
    await save(ALICE, document(MURRIK));
    await save(ALICE, document("fireball", { kind: "spell" }));
    const characters = await pull("character", null);
    // Les sorts ont leur propre flux : ils n'apparaissent pas dans celui des personnages.
    expect(characters.map((row) => row.id).sort()).toEqual([MURRIK, YOMI].sort());

    const last = characters.at(-1)!;
    const cursor = { syncedAt: last.synced_at, id: last.id };
    expect(await pull("character", cursor)).toEqual([]);

    await nextServerTick();
    await save(ALICE, document(YOMI, { updatedAt: T1 }));
    expect((await pull("character", cursor)).map((row) => row.id)).toEqual([YOMI]);
  });

  it("la règle de lecture sert de clé à l'index de lecture incrémentale", async () => {
    // `private.can_read_document` doit rester recopiable dans la politique (ni `set search_path`,
    // ni sous-requête) : sinon elle est appelée à chaque ligne, et l'index ne sert plus à rien.
    const plan = await db.transaction(async (tx) => {
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ sub: ALICE, role: "authenticated" }),
      ]);
      await tx.exec("set local enable_seqscan = off");
      const { rows } = await tx.query<{ "QUERY PLAN": string }>(
        `explain select id from public.documents
         where kind = 'character' and synced_at > '2026-01-01' order by synced_at, id`,
      );
      return rows.map((row) => row["QUERY PLAN"]).join("\n");
    });
    expect(plan).toMatch(/documents_pull_idx/);
    expect(plan).toMatch(/Index Cond: \(\(owner_id = /);
    expect(plan).not.toMatch(/can_read_document/);
  });
});

describe("contraintes", () => {
  const insert = (data: unknown, overrides: Partial<DocumentRow> = {}) => {
    const base = { ...document(YOMI), ...overrides };
    return as(ALICE, INSERT, [
      base.kind,
      base.id,
      JSON.stringify(data),
      base.updated_at,
      base.deleted_at,
    ]);
  };
  const data = (changes: Record<string, unknown> = {}) => ({
    ...(JSON.parse(document(YOMI).data) as Record<string, unknown>),
    ...changes,
  });
  const without = (key: string) => {
    const { [key]: _removed, ...rest } = data();
    return rest;
  };

  it("accepte un document bien formé, supprimé ou non", async () => {
    await expect(insert(data())).resolves.toBeDefined();
    await expect(
      insert(data({ id: MURRIK, deletedAt: T1 }), { id: MURRIK, deleted_at: T1 }),
    ).resolves.toBeDefined();
  });

  it("refuse un document qui n'est pas un objet", async () => {
    await expect(insert([1, 2])).rejects.toThrow(/documents_data_matches_columns/);
  });

  it("refuse un document dont l'identifiant diffère de la colonne, ou qui n'en a pas", async () => {
    await expect(insert(data({ id: MURRIK }))).rejects.toThrow(/documents_data_matches_columns/);
    await expect(insert(without("id"))).rejects.toThrow(/documents_data_matches_columns/);
  });

  it("refuse une date de modification qui diffère de la colonne, ou absente (elle départage les conflits)", async () => {
    await expect(insert(data({ updatedAt: T2 }))).rejects.toThrow(/documents_data_matches_columns/);
    await expect(insert(without("updatedAt"))).rejects.toThrow(/documents_data_matches_columns/);
  });

  it("refuse un état de suppression qui diffère de la colonne", async () => {
    await expect(insert(data({ deletedAt: T1 }))).rejects.toThrow(/documents_data_matches_columns/);
    await expect(insert(data(), { deleted_at: T1 })).rejects.toThrow(
      /documents_data_matches_columns/,
    );
  });

  it.each(["Character", "spell-list", "", "1spell", "_spell", "spell list"])(
    "refuse une sorte de forme invalide (%j)",
    async (kind) => {
      await expect(insert(data(), { kind })).rejects.toThrow(/documents_kind_format/);
    },
  );

  it("accepte une sorte de forme valide qui n'existe pas encore", async () => {
    await expect(insert(data(), { kind: "inventory_item" })).resolves.toBeDefined();
  });

  it("refuse un document de plus de 1 Mo", async () => {
    await expect(insert(data({ notes: "x".repeat(1_200_000) }))).rejects.toThrow(
      /documents_data_size/,
    );
  });
});
