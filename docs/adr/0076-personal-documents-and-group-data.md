# 0076 — Modèle de données : documents personnels et données de groupe

**Statut** : Acceptée

## Contexte

L'[ADR 0075](0075-optional-account-local-first-sync.md) synchronise les documents d'un joueur avec
Supabase. Des fonctions partagées viendront plus tard, sans rien de figé :

- des groupes d'aventuriers, où chacun voit les fiches des autres en lecture seule ;
- une bibliothèque de sorts de groupe ;
- un inventaire partagé, avec le journal de ses mouvements ;
- un profil MJ qui voit tout.

Le schéma posé maintenant ne doit pas obliger à le refaire ce jour-là.

Faits vérifiés le 08/12/2026 :

- Les personnages de démo ont des identifiants fixes (`public/demo/demo-backup.json`,
  [0072](0072-demo-data.md)) : deux comptes qui chargent la démo ont les mêmes.
- Les identifiants de sorts sont ceux d'open5e (`slug` ou `key`,
  `src/import-export/open5e-adapter.ts`) : ils ne sont pas uniques d'un joueur à l'autre.
- `generateId` (`src/domain/id.ts`) a une solution de secours qui ne produit pas un UUID.
- `Character` porte `createdAt`, `updatedAt` et le journal. `Spell` n'a pas de date de
  modification. Chaque objet d'inventaire a un identifiant.

workout-manager a commencé par une table par ressource (`workouts`), puis en a ajouté une seconde
de même forme pour sa bibliothèque d'exercices (`library_items`, son [ADR 0035][wm-0035]).

## Décision

1. **Une table générique `documents`** : `owner_id`, `kind`, `id` (text), `data` (jsonb),
   `updated_at`, `deleted_at`, `synced_at`. Clé primaire (`owner_id`, `kind`, `id`) : les
   identifiants de démo et de sorts se répètent d'un compte à l'autre, et rien n'empêche un sort
   d'avoir l'identifiant d'un personnage.
   - `id` est du texte : ni les identifiants d'open5e ni la solution de secours de `generateId` ne
     sont des UUID.
   - `kind` vaut `character` ou `spell`. D'autres sortes viendront plus tard sans migration de
     schéma ni nouveau flux de synchronisation : `kind` est contrôlé par sa forme
     (`^[a-z][a-z_]*$`), pas par une liste fermée.
   - `data` contient le format du domaine, validé à la réception comme un import
     ([0004](0004-json-import-export-open5e-schema.md), [0023](0023-stored-format-migrations.md)),
     avec les règles de l'ADR 0075.
   - Une contrainte impose que `updated_at` soit la date du document, comme dans workout-manager :
     les colonnes et le document ne peuvent pas se contredire.
   - Le propriétaire et la sorte d'une ligne ne changent jamais. `owner_id` référence le compte
     (`auth.users`), avec suppression en cascade.
   - Une ligne supprimée garde son document entier. Aucune suppression définitive, sauf celle du
     compte : une suppression par erreur reste récupérable sur le serveur.
   - Règles d'accès : le propriétaire lit, crée et modifie ses documents. Un visiteur non connecté
     n'a aucun droit.
2. **Trois règles qui préparent les groupes** :
   - a. un document n'a qu'un auteur, son propriétaire ; les autres peuvent seulement le lire. C'est
     ce qui permet de garder « la plus récente gagne » ;
   - b. une donnée partagée ne va jamais dans un document personnel. Elle vit dans des tables du
     groupe, modifiées en ligne par des fonctions SQL qui écrivent l'état et le journal dans une
     même transaction ;
   - c. les droits de lecture passent tous par une seule fonction SQL : ouvrir la lecture au groupe
     ne changera qu'elle. Aujourd'hui, elle autorise seulement le propriétaire (`auth.uid()`).
3. **Le MJ est un rôle dans un groupe (`gm`)**, pas un type de profil.
4. **Transfert de butin** : l'inventaire reste dans la fiche. C'est l'appareil du joueur qui reçoit
   l'objet qui l'ajoute à sa fiche ; le serveur le retire du coffre et écrit le mouvement.
5. **Champs privés** (journal, notes) : à trancher quand les groupes arriveront. On ne découpe pas
   la fiche : la lecture partagée passera par une fonction qui retire les champs privés.
6. **Filet de sécurité** : la première migration installe le déclencheur d'événements `ensure_rls`
   de la [documentation Supabase](https://supabase.com/docs/guides/database/postgres/event-triggers),
   qui active la sécurité par ligne sur toute table créée ensuite dans `public`. Sa fonction est
   rangée dans un schéma non exposé à l'API (`private`), alors que l'exemple de la documentation la
   crée dans le schéma courant. La table `documents` active aussi sa sécurité par ligne elle-même :
   le déclencheur ne rattrape que les oublis. Si PGlite n'accepte pas les déclencheurs d'événements
   (à vérifier au moment de la migration), il n'est testé que sur la base locale Supabase.
7. **Tables de groupe, en simple esquisse, explicitement non décidées** :
   - `groups` ;
   - `group_members`, avec un rôle `player` ou `gm` ;
   - `group_characters` ;
   - `group_library_items` : les sorts du groupe, que chaque joueur importe par copie dans sa
     bibliothèque ;
   - `group_inventory_items` : le coffre ;
   - `inventory_movements` : on ne fait qu'y ajouter, et tout le groupe peut le lire.

## Conséquences

- Une nouvelle sorte de document ne demande que du code client : ni table, ni migration, ni flux.
- Ouvrir la lecture à un groupe ne touchera qu'une fonction SQL.
- Un MJ ne modifie jamais la fiche d'un joueur. Ce qu'il lui donne passe par les tables du groupe,
  comme le butin.
- Les actions de groupe demandent le réseau : elles s'exécutent en ligne, dans des fonctions SQL,
  alors que les fiches restent local d'abord.
- Si l'application se ferme entre le retrait du coffre et l'ajout à la fiche, l'objet a quitté le
  coffre sans arriver dans la fiche. Le mouvement, écrit par le serveur, permettra de le rattraper :
  à préciser avec les groupes.
- Synchroniser les sorts demandera d'ajouter une date de modification à `Spell` (champ facultatif,
  sans migration), puisque `updated_at` doit être celle du document.
- Les recherches dans le contenu d'une fiche passeront par les opérateurs JSONB et leurs index,
  moins confortables que des colonnes.
- Le déclencheur `ensure_rls` ne couvre que les tables créées après lui, et seulement dans
  `public` : il passe donc dans la première migration, avant toute table.

[wm-0035]: https://github.com/TwelveLab12/workout-manager/blob/main/docs/adr/0035-synchro-de-la-bibliotheque.md
