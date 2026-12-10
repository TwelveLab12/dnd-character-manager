// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createSupabaseTestDatabase, type SupabaseTestDatabase } from "@/test/supabase-database";

// Teste le filet `ensure_rls` (migration `*_ensure_rls.sql`, ADR 0076 point 6) sur un vrai Postgres
// (PGlite) : toute table créée après lui dans `public` reçoit la sécurité par ligne. PGlite tourne en
// superuser, sans supautils : la restriction propre aux projets hébergés (déclencheur ignoré pour les
// superusers) n'est pas reproduite ici, voir #225.

let server: SupabaseTestDatabase;
let db: SupabaseTestDatabase["db"];

beforeAll(async () => {
  server = await createSupabaseTestDatabase();
  db = server.db;
});

afterAll(async () => {
  await db.close();
});

async function hasRowSecurity(table: string): Promise<boolean | undefined> {
  const { rows } = await db.query<{ on: boolean }>(
    "select relrowsecurity as on from pg_class where oid = $1::regclass",
    [table],
  );
  return rows[0]?.on;
}

describe("filet ensure_rls", () => {
  it("est installé et actif, avec sa fonction dans le schéma private", async () => {
    const { rows } = await db.query<{ enabled: string; schema: string }>(`
      select e.evtenabled as enabled, n.nspname as schema
      from pg_event_trigger e
      join pg_proc p on p.oid = e.evtfoid
      join pg_namespace n on n.oid = p.pronamespace
      where e.evtname = 'ensure_rls'
    `);
    expect(rows).toEqual([{ enabled: "O", schema: "private" }]);
  });

  it.each([
    ["create table", "public.rls_probe_table", "create table public.rls_probe_table (id int)"],
    [
      "create table as",
      "public.rls_probe_as",
      "create table public.rls_probe_as as select 1 as id",
    ],
    ["select into", "public.rls_probe_into", "select 1 as id into public.rls_probe_into"],
  ])(
    "active la sécurité par ligne d'une table créée ensuite dans public (%s)",
    async (_, table, sql) => {
      await db.exec(sql);
      expect(await hasRowSecurity(table)).toBe(true);
    },
  );

  it("active aussi celle d'une table partitionnée", async () => {
    await db.exec("create table public.rls_probe_parted (id int) partition by range (id)");
    expect(await hasRowSecurity("public.rls_probe_parted")).toBe(true);
  });

  it("ne touche pas aux tables des autres schémas", async () => {
    await db.exec("create schema rls_probe_other; create table rls_probe_other.t (id int)");
    expect(await hasRowSecurity("rls_probe_other.t")).toBe(false);
  });

  it("ni les visiteurs ni les comptes n'ont droit à sa fonction", async () => {
    const { rows } = await db.query<{ anon: boolean; authenticated: boolean }>(`
      select
        has_function_privilege('anon', 'private.rls_auto_enable()', 'execute') as anon,
        has_function_privilege('authenticated', 'private.rls_auto_enable()', 'execute')
          as authenticated
    `);
    expect(rows).toEqual([{ anon: false, authenticated: false }]);
  });

  it("le schéma private est fermé aux visiteurs", async () => {
    const { rows } = await db.query<{ usage: boolean }>(
      "select has_schema_privilege('anon', 'private', 'usage') as usage",
    );
    expect(rows).toEqual([{ usage: false }]);
  });
});
