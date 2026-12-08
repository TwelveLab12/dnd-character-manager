# 0075 — Compte facultatif et synchronisation local d'abord avec Supabase

**Statut** : Acceptée

## Contexte

L'[ADR 0005](0005-no-auth-no-backend-v1-scope.md) excluait de la v1 tout compte et tout serveur de
données. Il annonçait qu'une v2 ajouterait l'authentification et une implémentation
`Api*Repository` ([0002](0002-repository-pattern-localstorage-v1.md)), qui remplacerait
localStorage. Le cadrage du 08/12/2026 décide d'un compte facultatif et de la synchronisation des
personnages avec Supabase, pour le 19/12/2026.

Faits vérifiés dans le code le 08/12/2026 :

- Les trois repositories (personnages, sorts, historique) sont asynchrones et créés à un seul
  endroit, `repository-provider.tsx`.
- Le mode jeu enregistre à chaque action (`withCurrent`, [0012](0012-play-mode-vs-configuration-mode.md)
  et [0061](0061-activity-log.md)).
- L'application doit fonctionner hors ligne ([0045](0045-offline-service-worker.md)).

Un `Api*Repository` qui remplacerait localStorage mettrait le réseau dans chaque action de jeu, et
l'application ne marcherait plus hors ligne.

workout-manager, du même auteur, synchronise déjà ses données avec Supabase en production (ses ADR
[0007][wm-0007], [0010][wm-0010], [0011][wm-0011], [0012][wm-0012], [0035][wm-0035],
[0041][wm-0041] et [0048][wm-0048]). On reprend ses choix, avec deux différences : le stockage
local est localStorage et non IndexedDB (Dexie), et le rendu est celui de Next.js standard et non
une SPA.

Le code de ce dépôt impose quatre précautions au moteur :

- `LocalStorageClient.read()` renvoie la valeur vide (`[]`) si les données sont corrompues ou
  d'une version plus récente que l'application. Un moteur qui déduirait une suppression de
  l'absence d'un document effacerait tout le compte.
- `LocalStorageCharacterRepository.update()` réécrit `updatedAt` à l'heure de l'appareil. Une
  version reçue du serveur qui passerait par là deviendrait une modification locale.
- `characterSchema` valide avec `z.object`, qui retire les champs inconnus. workout-manager a eu ce
  défaut en production (TwelveLab12/workout-manager#111) : un appareil resté sur une version plus
  ancienne recevait des documents amputés, puis les renvoyait ainsi.
- `upsertMany`, qui sert à l'import, remplace sans regarder les dates. Avec le moteur de
  workout-manager, une copie locale plus ancienne que celle du serveur ne serait ni envoyée ni
  relue : les appareils resteraient différents.

Le projet Supabase hébergé existe : `dnd-character-manager`, offre gratuite, région Europe. La Data
API est activée, l'exposition automatique des nouvelles tables désactivée, et rien n'active la
sécurité par ligne automatiquement (la requête sur `pg_event_trigger` ne renvoie aucune ligne).

## Décision

Remplace 0005. Précise 0002 : les repositories localStorage restent, et la synchronisation est un
module à part, pas un `Api*Repository` qui remplacerait localStorage. Respecte 0045.

1. **Supabase fournit la base et l'authentification. Le compte reste facultatif** : sans compte,
   l'application fonctionne comme aujourd'hui, en local.
2. **Local d'abord.** localStorage reste la source de vérité de l'interface. Supabase en est une
   copie, mise à jour en arrière-plan. Aucune donnée ne passe par le serveur Next.js : supabase-js
   parle à Supabase depuis le navigateur, et la sécurité par ligne protège les données. Pas d'ORM,
   comme dans workout-manager ([0010][wm-0010]).
3. **Conflits, comme dans workout-manager** :
   - par document, la date `updatedAt` la plus récente gagne, et un déclencheur l'impose aussi côté
     serveur ;
   - les suppressions sont logiques (`deleted_at`) ;
   - la lecture incrémentale suit l'horloge du serveur, `synced_at`, avec le curseur
     (`synced_at`, `id`) et un recouvrement de quelques secondes.

   Risque accepté : un appareil dont l'horloge est très fausse peut écraser une version plus
   récente.

4. **Le moteur est repris de workout-manager ([0012][wm-0012]) et adapté à localStorage** :
   - le serveur est vu par une interface étroite : lire ce qui a changé (`pull`), envoyer un
     document (`push`) ;
   - l'appareil aussi : lister tous les documents, suppressions comprises, appliquer une version
     reçue, connaître la version que détient le serveur, garder le curseur. Si le stockage local
     change un jour, seule son implémentation sur localStorage est à réécrire ;
   - pas de file d'écritures : un état par compte et par document, gardé dans localStorage à part
     des fiches, dit ce qui reste à envoyer ;
   - un pilotage à part regroupe les demandes rapprochées, ne lance jamais deux passes en même
     temps, reprend après un échec avec un délai croissant et ne tente rien hors ligne ;
   - `repository-provider.tsx` reste le seul point d'instanciation et branche aussi la
     synchronisation. Le moteur ne fait rien sans compte ni projet configuré ;
   - pas de paquet commun avec workout-manager pour l'instant ([0011][wm-0011] : on n'extrait le code
     qu'à sa deuxième utilisation sans modification, et localStorage en demande).

   Quatre règles, tirées des faits ci-dessus :
   - a. **Suppression logique sur l'appareil aussi.** Un champ facultatif `deletedAt` dans
     `Character`, que les repositories filtrent. Il ne demande pas de migration : son absence vaut
     « non supprimé » ([0023](0023-stored-format-migrations.md)). Une suppression ne se déduit
     jamais de l'absence d'un document.
   - b. **Une version reçue est écrite telle quelle**, `updatedAt` compris, puis notée comme connue
     du serveur. Elle ne prévient l'interface et le pilotage que si elle change le contenu local.
   - c. **Les champs inconnus sont gardés à la lecture** (`looseObject`). À date égale et contenu
     différent, la version du serveur gagne : elle répare une copie abîmée par une version plus
     ancienne de l'application.
   - d. **Un import qui remplace un document compte comme une modification faite à cet instant.**
     L'aperçu signale quand la version importée est plus ancienne que la version actuelle. C'est un
     écart avec workout-manager, où l'import ne remplace que par plus récent : ici, la sauvegarde
     « Exporter tout » doit pouvoir restaurer après un incident de synchronisation.

5. **Authentification** : Supabase Auth, session gardée par supabase-js dans le navigateur.
   Frontière `src/lib/auth/` : le reste du code n'importe jamais `supabase.auth` directement. Lien
   magique, plus Google si utile : les méthodes se choisissent à l'implémentation. Inscriptions
   fermées jusqu'aux groupes, puis sur invitation.
6. **Périmètre au 19/12** : les personnages, journal compris puisqu'il est dans la fiche. Les sorts
   s'il reste de la marge. L'historique des actions reste propre à chaque appareil
   ([0061](0061-activity-log.md)). Les textes de sorts importés iraient dans la base privée du
   joueur, protégée par la sécurité par ligne, jamais dans le dépôt public : c'est compatible avec
   la règle 11 de [`docs/architecture.md`](../architecture.md).
7. **Environnements** :
   - une base locale jetable (CLI Supabase et Docker) pour le développement et les tests ;
   - un projet hébergé en Europe pour la production ;
   - des aperçus Vercel sans base ;
   - jamais la base de production en local ni dans les tests.

   La CLI v3 est une devDependency en version figée. Ses règles arrivent avec le module du kit : une
   commande vers le projet hébergé porte toujours `--remote` et se lance à la main, jamais par un
   agent ni un script ([0048][wm-0048]).

8. **L'outillage vient du module supabase de claude-kit** (TwelveLab12/claude-kit#57) : on ne
   l'installe pas à la main ici.

Écartés :

- **Un `Api*Repository`** qui remplacerait localStorage, comme l'annonçaient 0002 et 0005 : voir le
  contexte.
- **IndexedDB (Dexie) pour le 19/12.** Il rapprocherait le code de celui de workout-manager et
  apporterait des transactions. Mais migrer les données des joueurs en même temps que la
  synchronisation ferait deux changements risqués sur les mêmes données. Suivi dans une issue en
  Backlog (#226).
- **Des cookies de session côté serveur** (`@supabase/ssr`) : aucun accès aux données ne passe par
  le serveur Next.js.
- **Un contrôle de version du format côté serveur**, qui refuserait l'écriture d'une application
  plus ancienne. Il faudrait monter une version à chaque champ facultatif, ce que la règle 3 de
  `docs/architecture.md` évite justement : ce serait une fausse sécurité. La règle c suffit.

## Conséquences

- Sans compte, ou sans projet configuré (aperçus Vercel, développement sans Docker), rien ne change
  pour le joueur.
- Un même document modifié sur deux appareils avant qu'ils se synchronisent garde la modification
  la plus récente ; l'autre est perdue. Cela vaut aussi pour un brouillon de configuration
  enregistré après l'arrivée d'une version plus récente.
- L'état de synchronisation est par compte : un appareil qui change de compte enverrait tous ses
  personnages au nouveau. La première connexion demande l'accord avant d'envoyer.
- Le format des personnages gagne un champ facultatif, `deletedAt`. Les personnages supprimés
  restent sur l'appareil et sur le serveur jusqu'à une purge, à prévoir si le volume le justifie.
  Les listes et les exports ne les montrent pas.
- L'import change de comportement : une sauvegarde restaurée gagne sur tous les appareils du
  compte, même quand c'est une erreur. L'aperçu est le garde-fou.
- Le service worker ignore les requêtes vers une autre origine (`public/sw.js`) : aucun appel à
  Supabase n'entre dans son cache. Hors ligne, la synchronisation attend simplement le réseau.
- La session vit dans le stockage du navigateur, exposée à une éventuelle faille XSS. Le projet n'a
  pas de CSP aujourd'hui : c'est un garde-fou à surveiller.
- L'offre gratuite met en pause un projet resté une semaine sans activité. Rien n'est perdu ; la
  synchronisation est en erreur jusqu'à la relance du projet.
- Docker devient nécessaire pour développer avec un compte et lancer les tests e2e connectés.
- 0002 promettait qu'une implémentation serveur ne toucherait que `repository-provider.tsx`. La
  promesse tient pour les repositories, qui ne changent pas. La synchronisation, elle, est un
  module de plus, branché dans ce même fichier.

[wm-0007]: https://github.com/TwelveLab12/workout-manager/blob/main/docs/adr/0007-synchro-supabase-differee.md
[wm-0010]: https://github.com/TwelveLab12/workout-manager/blob/main/docs/adr/0010-supabase-jsonb-sans-orm.md
[wm-0011]: https://github.com/TwelveLab12/workout-manager/blob/main/docs/adr/0011-authentification-supabase-auth.md
[wm-0012]: https://github.com/TwelveLab12/workout-manager/blob/main/docs/adr/0012-moteur-de-synchro.md
[wm-0035]: https://github.com/TwelveLab12/workout-manager/blob/main/docs/adr/0035-synchro-de-la-bibliotheque.md
[wm-0041]: https://github.com/TwelveLab12/workout-manager/blob/main/docs/adr/0041-tests-sur-supabase-local.md
[wm-0048]: https://github.com/TwelveLab12/workout-manager/blob/main/docs/adr/0048-cli-supabase-v3-cible-explicite.md
