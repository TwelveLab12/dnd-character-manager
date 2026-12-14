# Supabase : projet hébergé et mise en production

Le compte et la synchronisation des personnages et des sorts (ADR
[0075](adr/0075-optional-account-local-first-sync.md) à
[0079](adr/0079-spell-library-sync.md)) s'appuient sur un projet Supabase hébergé. Ce document
décrit ses réglages, faits à la main dans les tableaux de bord de Supabase, de Resend et de Vercel,
tels que constatés à la mise en production du 11/12/2026 (#225).

Le développement et les tests ne touchent jamais ce projet : ils utilisent la base locale que
`pnpm db:start` démarre (`.claude/kit/supabase.md`). Le dépôt est public : ce document ne contient
ni la référence du projet, ni adresse e-mail, ni secret.

## Ce qui vient du dépôt, ce qui se règle à la main

| Élément                              | Rôle en production                                                                          |
| ------------------------------------ | ------------------------------------------------------------------------------------------- |
| `supabase/migrations/`               | Le schéma. L'intégration GitHub l'applique à chaque fusion sur `main`.                      |
| `supabase/config.toml`               | Décrit la base **locale** seulement (`site_url` en localhost). Jamais envoyé en production. |
| `supabase/templates/magic-link.html` | Le modèle d'e-mail, recopié à la main dans le tableau de bord.                              |
| Tableaux de bord                     | Auth, expéditeur, Data API, variables Vercel : tout le reste.                               |

Ce qui ne se fait jamais : `supabase config push`, qui enverrait la configuration locale en
production, et un bloc `[remotes]` dans `config.toml` qui vise la production. L'intégration GitHub
y pousserait alors ses réglages (#247).

## Le projet

- Offre gratuite, région Europe, Postgres 17 (`major_version` de `supabase/config.toml`).
- À la création : **Enable Data API** coché, **Automatically expose new tables** décoché. Une table
  n'est accessible que par les droits que sa migration lui accorde.
- Le mot de passe de la base va dans un gestionnaire de mots de passe : il ne s'affiche plus
  ensuite.
- La sécurité par ligne automatique vient de notre migration `ensure_rls` (ADR
  [0076](adr/0076-personal-documents-and-group-data.md)), pas d'une option du projet. Avant de
  brancher un nouveau projet, vérifier dans le SQL Editor qu'aucun déclencheur ne porte déjà ce nom,
  sinon la migration échoue :

  ```sql
  select evtname, evtfoid::regproc as fonction, evtowner::regrole as proprietaire
    from pg_event_trigger order by evtname;
  ```

  Le 11/12, avant la première migration, la liste ne contenait que les 6 déclencheurs de Supabase
  (`issue_pg_cron_access`, `pgrst_ddl_watch`…, propriétaire `supabase_admin`).

## Migrations : l'intégration GitHub de Supabase

Dans Project Settings › Integrations › GitHub :

| Réglage                | Valeur                            |
| ---------------------- | --------------------------------- |
| GitHub repository      | ce dépôt                          |
| Working directory      | `.`                               |
| Deploy to production   | **activé**                        |
| Production branch name | `main`                            |
| Automatic branching    | désactivé (réservé à l'offre Pro) |

L'intégration marche sur l'offre gratuite. L'encart « Upgrade to the Pro Plan to enable branching »
ne concerne que les branches d'aperçu, une base par pull request. Le 11/12, il a d'abord été lu
comme un refus de toute l'intégration.

À chaque fusion sur `main`, Supabase publie sur le commit un check nommé « Supabase Preview » : c'est
le déploiement des nouvelles migrations en production, malgré son nom. Le premier déploiement a
suivi la fusion de #248 et a appliqué les deux migrations. On n'a pas vérifié si l'activation seule
de l'option déploie quelque chose.

Une migration et le code qui s'en sert arrivent par la même fusion, mais Vercel et Supabase
déploient chacun de leur côté : l'application peut être en ligne avant la migration, et la
synchronisation échouer le temps qu'elle arrive.

### Repli : à la main, dans un terminal

Si un déploiement échoue, une personne applique les migrations elle-même, depuis la racine du dépôt.
Aucun script, aucune CI, aucun agent ne lance ces commandes (règle 7 de l'ADR
[0075](adr/0075-optional-account-local-first-sync.md)).

```bash
pnpm exec supabase login
pnpm exec supabase migration list --remote=<project-ref>
pnpm exec supabase db push --remote=<project-ref> --dry-run
pnpm exec supabase db push --remote=<project-ref>
```

`<project-ref>` figure dans l'adresse du tableau de bord. Sans `--remote`, la CLI vise la base
locale. Avant de répondre à `db push`, lire la ligne `Target:` : elle doit nommer le projet hébergé,
et non `local stack`. Entrée vaut « Non ». Jamais `--yes`. Si la CLI demande le mot de passe de la
base, le taper dans le terminal, et nulle part ailleurs.

## Contrôles après une migration

Dans le SQL Editor du projet. L'éditeur n'affiche que le résultat de la dernière requête : lancer
chaque bloc séparément. La base locale donne la référence : la même requête doit y renvoyer la même
chose.

**Bloc 1, une ligne par contrôle :**

```sql
select 'migrations appliquées' as controle,
       string_agg(version || ' ' || name, ', ' order by version) as resultat
  from supabase_migrations.schema_migrations
union all
select 'déclencheur ensure_rls',
       string_agg(evtname || ' (propriétaire ' || evtowner::regrole::text || ', état ' || evtenabled::text || ')', ', ')
  from pg_event_trigger where evtname = 'ensure_rls'
union all
select 'propriétaire de public.documents', relowner::regrole::text
  from pg_class where oid = 'public.documents'::regclass
union all
select 'propriétaire de private.rls_auto_enable', proowner::regrole::text
  from pg_proc where oid = 'private.rls_auto_enable'::regproc
union all
select 'sécurité par ligne de documents', relrowsecurity::text
  from pg_class where oid = 'public.documents'::regclass
union all
select 'tables de public sans sécurité par ligne', coalesce(string_agg(tablename, ', '), 'aucune')
  from pg_tables where schemaname = 'public' and not rowsecurity
union all
select 'version de Postgres', current_setting('server_version');
```

**Bloc 2, droits et politiques de `documents`, une ligne par élément :**

```sql
select 'droit' as type,
       coalesce(nullif(a.grantee::regrole::text, '-'), 'PUBLIC') as qui,
       string_agg(a.privilege_type, ', ' order by a.privilege_type) as detail
  from pg_class c, aclexplode(c.relacl) a
 where c.oid = 'public.documents'::regclass
 group by a.grantee
union all
select 'politique', policyname, cmd || ' pour ' || array_to_string(roles, ',')
  from pg_policies where schemaname = 'public' and tablename = 'documents'
order by 1, 2;
```

**Bloc 3, la sonde.** Il crée une table puis lève une erreur, ce qui annule tout : l'erreur affichée
est le résultat attendu.

```sql
do $$
declare
  rls boolean;
begin
  create table public.rls_probe ();
  select relrowsecurity into rls from pg_class where oid = 'public.rls_probe'::regclass;
  raise exception 'Sonde annulée, rien n''est créé. rls_probe.relrowsecurity = %', rls;
end
$$;
```

Résultats du 11/12, identiques à ceux de la base locale :

| Contrôle                                    | Attendu                                                                          |
| ------------------------------------------- | -------------------------------------------------------------------------------- |
| Migrations                                  | toutes celles de `supabase/migrations/`                                          |
| `ensure_rls`                                | propriétaire `postgres`, état `O`                                                |
| Propriétaire de `documents`, de la fonction | `postgres`                                                                       |
| Sécurité par ligne de `documents`           | `true`, et aucune table de `public` sans sécurité par ligne                      |
| Droits sur `documents`                      | `authenticated` : `INSERT, SELECT, UPDATE` ; `postgres`, le propriétaire         |
| Politiques                                  | `documents_insert`, `documents_select`, `documents_update`, pour `authenticated` |
| Version                                     | 17.x                                                                             |
| Sonde                                       | erreur qui se termine par `relrowsecurity = t`                                   |

Une ligne de droits pour `anon`, `service_role` ou `PUBLIC` est à examiner. Un `f` à la sonde veut
dire que le déclencheur ne s'applique pas au rôle qui crée les tables.

### Data API

Dans Integrations › Data API › Settings :

- **Exposed schemas** : `public` et `graphql_public`. Jamais `private`, qui range les fonctions
  internes.
- **Automatically expose new tables** : désactivé.
- **Exposed tables** affiche « 0 of 1 » : la documentation de Supabase ne dit pas ce que ce compteur
  retient. L'accès passe par les droits de la migration, et la synchronisation marche. Ne pas y
  toucher : il ajouterait des droits que la migration n'accorde pas, et la production ne
  correspondrait plus au dépôt.

## Authentification

La connexion se fait par un code à 6 chiffres reçu par e-mail, ou par le lien du même e-mail (ADR
[0077](adr/0077-email-code-sign-in-dashboard-accounts.md)).

### Comptes

Les inscriptions sont fermées : dans Authentication › Sign In / Providers › Email, **Allow new users
to sign up** reste désactivé. Un compte se crée dans Authentication › Users › Add user, déjà
confirmé, et non par une invitation (ADR 0077). Un compte se supprime au même endroit.

### Code et adresses

| Où                          | Réglage              | Valeur                                    |
| --------------------------- | -------------------- | ----------------------------------------- |
| Sign In / Providers › Email | Email OTP Length     | `6`                                       |
| Sign In / Providers › Email | Email OTP Expiration | `3600` secondes                           |
| URL Configuration           | Site URL             | `https://dnd.brunoschvartz.dev`           |
| URL Configuration           | Redirect URLs        | `https://dnd.brunoschvartz.dev/**`, seule |

Un projet neuf envoie un code à **8 chiffres**, que l'application refuse, et sa Site URL vaut
`http://localhost:3000` : le lien de l'e-mail mène alors à localhost. Les deux défauts ont été
constatés le 11/12, sur le premier envoi d'essai.

Les Redirect URLs n'ont ni localhost (la base de production ne sert jamais en local, règle 7 de
l'ADR 0075) ni les aperçus Vercel, qui n'ont pas de compte (ADR 0077).

### Expéditeur : Resend

Supabase envoie les e-mails en SMTP par [Resend](https://resend.com). Aucun code de l'application
n'est concerné.

1. **Domaine** : dans Resend › Domains, le domaine d'envoi doit afficher **Verified**. Il est
   partagé avec les autres applications du même domaine.
2. **Clé** : Resend › API Keys › Create API Key, une clé propre à ce projet, permission **Sending
   access**, restreinte au domaine. Elle ne s'affiche qu'une fois. Elle se colle dans Supabase
   **seulement** : ni dans le dépôt, ni dans un `.env`, ni dans Vercel, ni dans une conversation. En
   cas de fuite, la révoquer dans Resend et coller la nouvelle dans Supabase.
3. **SMTP** : Authentication › Emails › SMTP Settings, **Enable custom SMTP** :

   | Champ                     | Valeur                                   |
   | ------------------------- | ---------------------------------------- |
   | Sender email address      | une adresse `noreply` du domaine vérifié |
   | Sender name               | `D&D Perso`                              |
   | Host                      | `smtp.resend.com`                        |
   | Port number               | `465`                                    |
   | Minimum interval per user | `60` secondes                            |
   | Username                  | `resend`                                 |
   | Password                  | la clé de l'étape 2                      |

### Modèle d'e-mail

Sur l'offre gratuite, les modèles ne deviennent modifiables qu'une fois le SMTP personnel branché.
Dans Authentication › Emails › **Magic link or OTP** :

- **Subject** : celui de `[auth.email.template.magic_link]` dans `supabase/config.toml` ;
- **Body** : en mode Source, tout le contenu de `supabase/templates/magic-link.html`.

Le modèle par défaut ne contient qu'un lien, sans `{{ .Token }}` : sans le nôtre, l'e-mail n'a pas
de code et la connexion par code est impossible. Le dépôt est la référence : une modification du
modèle se fait dans `supabase/templates/`, puis se recopie ici.

### Envoi d'essai

Authentication › Users, sur la ligne d'un compte : ⋮ › **Send magic link**. On attend un e-mail en
français, de « D&D Perso », avec un code à 6 chiffres et un lien qui se termine par
`redirect_to=https://dnd.brunoschvartz.dev`. S'il n'arrive pas : Resend › Logs (le message est-il
parti ?), puis Authentication › Audit Logs (l'envoi a-t-il été tenté ?).

Un code et un lien reçus connectent au compte pendant une heure : ne pas les montrer, même en
capture d'écran.

### Limites d'envoi

Valeurs à vérifier dans Authentication › Rate Limits :

| Limite                  | Valeur                                     | Message de l'application                                                                      |
| ----------------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------- |
| Délai par adresse       | un e-mail par minute pour une même adresse | « Un code vient déjà d'être envoyé à cette adresse. Vous pourrez en demander un autre dans… » |
| E-mails du projet       | 30 par heure avec un SMTP personnel        | « Trop d'e-mails ont été demandés pour le moment. Réessayez plus tard. »                      |
| Requêtes par adresse IP | voir Rate Limits                           | même message                                                                                  |

## Variables Vercel

Dans le projet Vercel, Settings › Environment Variables, environnement **Production** seulement :

| Nom                                    | Valeur                                              |
| -------------------------------------- | --------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`             | la Project URL, `https://<project-ref>.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | la clé publique, qui commence par `sb_publishable_` |

Le bouton **Connect** du tableau de bord Supabase donne les deux. Jamais la clé secrète
(`sb_secret_…`) ni `service_role`.

- Type **Config**, pas Secret : ces valeurs sont publiques par nature, le navigateur les lit.
  Vercel signale toute variable `NEXT_PUBLIC_` dont le nom contient « key » : **Mark as Safe**,
  puisque c'est la clé publique.
- Les deux ensemble ou aucune : une seule fait échouer le build (`next.config.ts`). Sans elles,
  `/account` répond 404, comme sur les aperçus (ADR 0077).
- Les variables `NEXT_PUBLIC_` sont figées au build : après un changement, redéployer depuis
  Deployments, ⋮ › **Redeploy**, en décochant **Use existing Build Cache**.
- Contrôle : `https://dnd.brunoschvartz.dev/account` répond 200.

## Ordre de mise en production

L'ordre suivi le 11/12, à reprendre pour un nouveau projet :

1. Créer le projet, fermer les inscriptions, créer les comptes.
2. Vérifier `pg_event_trigger`, puis brancher l'intégration GitHub avec « Deploy to production ».
3. Une fusion sur `main` applique les migrations ; lancer les contrôles SQL et vérifier la Data API.
4. Auth : SMTP Resend, puis le modèle, la longueur du code et les adresses. Envoi d'essai.
5. Variables Vercel, redéploiement, `/account` en 200.
6. Essai : connexion par code, synchronisation d'un personnage, réception sur un second appareil,
   suppression d'un personnage d'essai.

Vercel vient en dernier : dès que ses variables sont posées, la page compte est ouverte à tous.

## Mise en pause sur l'offre gratuite

Supabase met en pause un projet de l'offre gratuite dont la base reçoit peu de requêtes pendant une
semaine. Son propriétaire reçoit un e-mail avant la pause. Rien n'est perdu : le projet se restaure
depuis le tableau de bord, avec ses données, pendant un an
([Free project pausing](https://supabase.com/docs/guides/platform/free-project-pausing), lue le
22/11/2026 pour workout-manager).

Côté application, localStorage reste la source de vérité (ADR 0075) : les personnages restent sur
chaque appareil. Supposé, non observé : la synchronisation est en échec jusqu'à la restauration du
projet.
