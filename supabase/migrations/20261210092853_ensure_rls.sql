-- Filet de sécurité : toute table créée ensuite dans `public` reçoit la sécurité par ligne
-- (ADR 0076, point 6). Sans elle, une table qu'un GRANT expose à l'API serait lisible ligne par
-- ligne avec la clé publique.
--
-- Repris de la documentation Supabase (Database › Event Triggers, exemple `ensure_rls`), avec un
-- écart : la fonction est rangée dans `private`, un schéma que l'API n'expose pas, au lieu du schéma
-- courant. Chaque table active quand même sa sécurité par ligne elle-même : ce déclencheur ne
-- rattrape que les oublis, et seulement pour les tables créées après lui. D'où cette migration en
-- premier, avant toute table.
--
-- Sur un projet hébergé, seul le rôle `postgres` peut créer un déclencheur d'événements (extension
-- supautils), et supautils l'ignore quand la commande vient d'un superuser. Le contrôle après le
-- premier déploiement est noté dans #225.

create schema if not exists private;

-- Personne n'y a droit par défaut : chaque migration accorde explicitement ce qu'elle y range.
revoke all on schema private from public;

comment on schema private is
  'Fonctions internes, jamais exposées par l''API (absent des schémas de la Data API).';

create function private.rls_auto_enable() returns event_trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  cmd record;
begin
  for cmd in
    select * from pg_event_trigger_ddl_commands()
    where command_tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      and object_type in ('table', 'partitioned table')
  loop
    if cmd.schema_name = 'public' then
      execute format('alter table if exists %s enable row level security', cmd.object_identity);
    end if;
  end loop;
end;
$$;

comment on function private.rls_auto_enable() is
  'Active la sécurité par ligne de toute table créée dans public (déclencheur ensure_rls). ADR 0076.';

revoke all on function private.rls_auto_enable() from public;

create event trigger ensure_rls
  on ddl_command_end
  when tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
  execute function private.rls_auto_enable();
