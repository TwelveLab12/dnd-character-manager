-- Documents synchronisés (ADR 0076), selon les règles de l'ADR 0075.
--
-- Une ligne par document : le document complet (format du domaine : `Character`, plus tard `Spell`…)
-- est dans `data`. Les colonnes autour servent à résoudre les conflits et à lire de façon
-- incrémentale. Une table pour toutes les sortes : une sorte nouvelle ne demande ni table ni
-- migration, seulement du code client.

create table public.documents (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- `character`, `spell`… Contrôlée par sa forme et non par une liste fermée (ADR 0076).
  kind text not null,
  -- Du texte : ni les identifiants d'open5e ni la solution de secours de `generateId` ne sont des
  -- UUID.
  id text not null,
  data jsonb not null,
  -- Horloge de l'appareil qui a écrit : la plus récente gagne (voir `private.documents_guard`).
  updated_at timestamptz not null,
  -- Suppression logique : la ligne garde son document entier, pour que les autres appareils
  -- apprennent la suppression et qu'une suppression par erreur reste récupérable.
  deleted_at timestamptz,
  -- Horloge du serveur, posée à chaque écriture appliquée : curseur de la lecture incrémentale. Un
  -- appareil dont l'heure est fausse ne peut pas la fausser.
  synced_at timestamptz not null default clock_timestamp(),

  -- Les identifiants de démo et de sorts se répètent d'un compte à l'autre, et un sort peut avoir
  -- l'identifiant d'un personnage : la clé porte les trois.
  primary key (owner_id, kind, id),

  constraint documents_kind_format check (kind ~ '^[a-z][a-z_]*$'),

  -- Le document et les colonnes ne se contredisent pas. `is not distinct from` et non `=` : une
  -- contrainte CHECK est satisfaite quand son expression vaut NULL, donc avec `=` un document sans
  -- `id` ou sans `updatedAt` passerait. La forme propre à chaque sorte est validée par
  -- l'application, à la réception (ADR 0076, point 1).
  constraint documents_data_matches_columns check (
    jsonb_typeof(data) = 'object'
    and (data ->> 'id') is not distinct from id
    and (data ->> 'updatedAt')::timestamptz is not distinct from updated_at
    and (data ->> 'deletedAt')::timestamptz is not distinct from deleted_at
  ),

  -- Taille du document reçu, avant compression : la contrainte est vérifiée avant le stockage
  -- (vérifié le 10/12/2026). Une fiche de démo pèse moins de 10 Ko : au-delà de 1 Mo, c'est une
  -- erreur ou un abus.
  constraint documents_data_size check (pg_column_size(data) <= 1048576)
);

comment on table public.documents is
  'Documents synchronisés d''un compte (personnages, sorts…), une ligne par document. ADR 0076.';

-- Lecture incrémentale, sorte par sorte : « ce qui a changé depuis mon curseur (synced_at, id) ».
-- Le curseur de l'ADR 0075 s'applique au sein d'une sorte, où `id` est unique. Une sorte qu'une
-- version plus ancienne de l'application ne connaît pas se lira depuis le début une fois connue.
create index documents_pull_idx on public.documents (owner_id, kind, synced_at, id);

-- Garde-fou côté serveur, quel que soit le client :
--  * une écriture n'est appliquée que si elle est plus récente que la ligne en place ; plus ancienne
--    ou de même date, elle est ignorée sans erreur (renvoyer NULL l'ignore, y compris dans un
--    `insert ... on conflict do update`) ;
--  * le propriétaire, la sorte et l'identifiant d'une ligne ne changent jamais : un document renommé
--    sortirait des lectures sans que les autres appareils apprennent qu'il a disparu ;
--  * `synced_at` est toujours posé par le serveur.
create function private.documents_guard() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.owner_id <> old.owner_id then
      raise exception 'Le propriétaire d''un document ne change jamais.' using errcode = '42501';
    end if;
    if new.kind <> old.kind then
      raise exception 'La sorte d''un document ne change jamais.' using errcode = '23514';
    end if;
    if new.id <> old.id then
      raise exception 'L''identifiant d''un document ne change jamais.' using errcode = '23514';
    end if;
    if new.updated_at <= old.updated_at then
      return null;
    end if;
  end if;
  new.synced_at := clock_timestamp();
  return new;
end;
$$;

revoke all on function private.documents_guard() from public;

create trigger documents_guard
  before insert or update on public.documents
  for each row execute function private.documents_guard();

-- Les droits de lecture passent tous par cette fonction (ADR 0076, règle 2c) : ouvrir la lecture à
-- un groupe ne changera qu'elle. Elle reçoit la clé complète, puisque la lecture de groupe se fera
-- document par document. Aujourd'hui, seul le propriétaire lit.
--
-- Droits de l'invocateur, sans `set search_path` et sans sous-requête : Postgres recopie alors son
-- corps dans la politique, et la condition `owner_id = auth.uid()` sert de clé à l'index (calculée
-- une fois). Une clause `set` ou un `(select auth.uid())` l'en empêchent : la fonction serait
-- appelée à chaque ligne, sur un parcours complet (vérifié avec EXPLAIN le 10/12/2026). Sans
-- risque : les noms sont qualifiés, et avec les droits de l'invocateur un `search_path` détourné ne
-- donne à l'appelant que ses propres droits.
create function private.can_read_document(doc_owner uuid, doc_kind text, doc_id text)
returns boolean
language sql
stable
as $$
  select doc_owner = auth.uid()
$$;

comment on function private.can_read_document(uuid, text, text) is
  'Seule règle de lecture des documents (ADR 0076, règle 2c). Aujourd''hui : le propriétaire.';

revoke all on function private.can_read_document(uuid, text, text) from public;
grant usage on schema private to authenticated;
grant execute on function private.can_read_document(uuid, text, text) to authenticated;

-- Sécurité par ligne, activée par la table elle-même : `ensure_rls` ne rattrape que les oublis.
alter table public.documents enable row level security;

-- Droits explicites (`auto_expose_new_tables = false`). Aucun pour les visiteurs, ni pour
-- `service_role` : aucune donnée ne passe par un serveur (ADR 0075). Pas de DELETE : la suppression
-- est logique, et la seule suppression définitive est la cascade quand le compte est supprimé.
revoke all on table public.documents from public, anon, authenticated, service_role;
grant select, insert, update on table public.documents to authenticated;

create policy documents_select on public.documents
  for select to authenticated
  using (private.can_read_document(owner_id, kind, id));

-- Un document n'a qu'un auteur, son propriétaire (ADR 0076, règle 2a), même quand d'autres
-- pourront le lire : les écritures ne passent pas par la fonction de lecture.
create policy documents_insert on public.documents
  for insert to authenticated
  with check (owner_id = (select auth.uid()));

create policy documents_update on public.documents
  for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
