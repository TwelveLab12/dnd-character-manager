import { describe, expect, it } from "vitest";
import { RejectedDocumentError, RemoteError } from "./remote";
import { SupabaseRemoteStore, type DocumentsClient } from "./supabase-remote-store";

// Le serveur n'est ici qu'une traduction vers supabase-js : on vérifie ce qu'il demande et ce qu'il
// fait de la réponse. Le comportement de la base elle-même est testé sur le vrai SQL (sync.test.ts),
// et celui de PostgREST a été vérifié sur la base locale (upsert ignoré : aucune ligne rendue).

const USER = "11111111-1111-4111-8111-111111111111";
const S1 = "2026-12-10T16:13:55.133584+00:00";

type Call = [method: string, args: unknown[]];

/** Un faux client : enregistre la chaîne d'appels, et répond `result` quand on l'attend. */
function fakeClient(result: { data?: unknown; error?: { message: string; code?: string } | null }) {
  const calls: Call[] = [];
  const response = { data: result.data ?? null, error: result.error ?? null };
  const builder: Record<string, unknown> = {};
  for (const method of ["select", "eq", "order", "limit", "or", "upsert", "maybeSingle"]) {
    builder[method] = (...args: unknown[]) => {
      calls.push([method, args]);
      return builder;
    };
  }
  builder.then = (resolve: (value: typeof response) => unknown) => resolve(response);
  const client = {
    from: (table: string) => {
      calls.push(["from", [table]]);
      return builder;
    },
  } as unknown as DocumentsClient;
  return { client, calls };
}

const document = { id: "yomi", name: "Yomi", updatedAt: "2026-12-11T12:00:00.000Z" };

describe("SupabaseRemoteStore.pull", () => {
  it("lit une sorte, de la plus ancienne écriture à la plus récente, par pages", async () => {
    const { client, calls } = fakeClient({ data: [] });
    await new SupabaseRemoteStore(client, USER).pull("character", null, 200);
    expect(calls).toEqual([
      ["from", ["documents"]],
      ["select", ["id, data, synced_at"]],
      ["eq", ["kind", "character"]],
      ["order", ["synced_at", { ascending: true }]],
      ["order", ["id", { ascending: true }]],
      ["limit", [200]],
    ]);
  });

  it("reprend strictement après le curseur, valeurs entre guillemets", async () => {
    const { client, calls } = fakeClient({ data: [] });
    await new SupabaseRemoteStore(client, USER).pull(
      "character",
      { syncedAt: S1, id: 'a,"b"' },
      50,
    );
    expect(calls.find(([method]) => method === "or")).toEqual([
      "or",
      [`synced_at.gt."${S1}",and(synced_at.eq."${S1}",id.gt."a,\\"b\\"")`],
    ]);
  });

  it("rend les lignes telles quelles, et dit s'il reste une page", async () => {
    const rows = [
      { id: "a", data: { id: "a" }, synced_at: S1 },
      { id: "b", data: { id: "b" }, synced_at: S1 },
    ];
    const store = new SupabaseRemoteStore(fakeClient({ data: rows }).client, USER);
    expect(await store.pull("character", null, 2)).toEqual({
      rows: [
        { id: "a", data: { id: "a" }, syncedAt: S1 },
        { id: "b", data: { id: "b" }, syncedAt: S1 },
      ],
      hasMore: true,
    });
    expect((await store.pull("character", null, 3)).hasMore).toBe(false);
  });

  it("une erreur de lecture est passagère", async () => {
    const store = new SupabaseRemoteStore(fakeClient({ error: { message: "boom" } }).client, USER);
    await expect(store.pull("character", null, 10)).rejects.toThrow(RemoteError);
  });
});

describe("SupabaseRemoteStore.push", () => {
  it("envoie le document entier et ses colonnes, au nom du compte, en upsert sur la clé", async () => {
    const { client, calls } = fakeClient({ data: [{ synced_at: S1 }] });
    const deleted = { ...document, deletedAt: document.updatedAt };
    expect(await new SupabaseRemoteStore(client, USER).push("character", deleted)).toBe("applied");
    expect(calls).toEqual([
      ["from", ["documents"]],
      [
        "upsert",
        [
          {
            owner_id: USER,
            kind: "character",
            id: "yomi",
            data: deleted,
            updated_at: deleted.updatedAt,
            deleted_at: deleted.deletedAt,
          },
          { onConflict: "owner_id,kind,id" },
        ],
      ],
      ["select", ["synced_at"]],
    ]);
  });

  it("un document non supprimé envoie deleted_at à null", async () => {
    const { client, calls } = fakeClient({ data: [{ synced_at: S1 }] });
    await new SupabaseRemoteStore(client, USER).push("character", document);
    expect(calls[1]?.[1]).toEqual([
      expect.objectContaining({ deleted_at: null }),
      { onConflict: "owner_id,kind,id" },
    ]);
  });

  it("aucune ligne rendue : le serveur a ignoré l'envoi", async () => {
    const store = new SupabaseRemoteStore(fakeClient({ data: [] }).client, USER);
    expect(await store.push("character", document)).toBe("ignored");
  });

  it("un document que la base refuse (contrainte) est écarté, le reste se réessaie", async () => {
    const refused = fakeClient({ error: { message: "violates check constraint", code: "23514" } });
    await expect(
      new SupabaseRemoteStore(refused.client, USER).push("character", document),
    ).rejects.toThrow(RejectedDocumentError);

    const network = fakeClient({ error: { message: "Failed to fetch" } });
    await expect(
      new SupabaseRemoteStore(network.client, USER).push("character", document),
    ).rejects.toThrow(RemoteError);
  });
});

describe("SupabaseRemoteStore.fetch", () => {
  it("relit un document par sa sorte et son identifiant", async () => {
    const { client, calls } = fakeClient({ data: { id: "yomi", data: document, synced_at: S1 } });
    expect(await new SupabaseRemoteStore(client, USER).fetch("character", "yomi")).toEqual({
      id: "yomi",
      data: document,
      syncedAt: S1,
    });
    expect(calls).toEqual([
      ["from", ["documents"]],
      ["select", ["id, data, synced_at"]],
      ["eq", ["kind", "character"]],
      ["eq", ["id", "yomi"]],
      ["maybeSingle", []],
    ]);
  });

  it("rend null pour un document absent", async () => {
    const store = new SupabaseRemoteStore(fakeClient({ data: null }).client, USER);
    expect(await store.fetch("character", "absent")).toBeNull();
  });
});
