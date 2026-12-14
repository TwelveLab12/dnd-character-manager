# D&D Character Manager

Application web pour gérer ses personnages de Donjons & Dragons 5e, à la table comme hors partie. Elle remplace une feuille Google Sheet : les valeurs se calculent toutes seules (modificateurs, classe d'armure, jets de sauvegarde, attaques, emplacements de sorts) et un mode jeu suit l'état du personnage en temps réel.

**En ligne : [dnd.brunoschvartz.dev](https://dnd.brunoschvartz.dev)**

[![CI](https://github.com/TwelveLab12/dnd-character-manager/actions/workflows/ci.yml/badge.svg)](https://github.com/TwelveLab12/dnd-character-manager/actions/workflows/ci.yml)

**English —** A web app to manage D&D 5e characters at the table and away from it. It replaces a Google Sheet: derived values are computed automatically and a play mode tracks the character in real time. It runs in the browser and works offline, without an account; an optional account (sign-ups are closed for now) keeps characters and spells in sync across devices. Live at [dnd.brunoschvartz.dev](https://dnd.brunoschvartz.dev); documentation is in French.

## Ce que fait l'application

- **Plusieurs personnages**, chacun avec une fiche complète : caractéristiques, compétences, inventaire, capacités, sorts.
- **Mode jeu** : un tableau de bord pour la partie. Points de vie, repos, concentration, emplacements de sorts et utilisations de capacités se mettent à jour d'un geste, sans bouton « Enregistrer ».
- **Mode configuration** : la fiche complète, pour créer et faire évoluer le personnage.
- **Règles calculées** : les valeurs dérivées viennent des règles du jeu, pas d'une saisie manuelle. Quatre classes sont prises en charge à ce jour : clerc, barbare, moine et druide.
- **Utilisable sans réseau** : l'application s'installe sur l'écran d'accueil et fonctionne hors ligne.
- **Personnages de démo** : un bouton dans la liste vide, ou le lien direct [`/?demo=1`](https://dnd.brunoschvartz.dev/?demo=1), charge quatre personnages de niveau 3 et leurs sorts pour découvrir l'application sans rien saisir (voir l'[ADR 0072](docs/adr/0072-demo-data.md)).
- **Compte facultatif** : il synchronise les personnages et les sorts entre plusieurs appareils. Tout fonctionne aussi sans compte, et les inscriptions sont fermées pour le moment (voir l'[ADR 0075](docs/adr/0075-optional-account-local-first-sync.md)).
- **Sauvegarde** : import et export JSON des sorts, des personnages ou de l'ensemble, pour garder une copie ou passer d'un appareil à l'autre sans compte.

## Choix techniques

- **Next.js 16, React 19, TypeScript strict.** UI en Radix, shadcn/ui et Tailwind CSS.
- **Couche métier séparée de l'interface** (`src/domain/`) : les règles du jeu sont testées sans dépendre du framework.
- **Repository pattern** : l'accès aux données passe par des contrats. Le navigateur (`localStorage`) reste la source de vérité ; la synchronisation avec Supabase est un module à part, ajouté sans réécrire la logique métier.
- **Données validées par Zod** à chaque import, avec aperçu ligne par ligne avant d'écrire quoi que ce soit.
- **Formats versionnés** : une évolution du format des fiches migre les données déjà enregistrées au lieu de les perdre.
- **Qualité** : tests Vitest, ESLint, TypeScript, et une CI qui exécute le tout avant chaque mise en production sur Vercel.
- **Décisions documentées** : chaque choix structurant a son [ADR](docs/adr), résumé dans la [synthèse d'architecture](docs/architecture.md) ; le rôle de chaque dépendance est dans [`docs/dependencies.md`](docs/dependencies.md).

## Contraintes légales et données

- **Aucun texte officiel de sorts n'est fourni avec l'application.** Les textes officiels sont protégés par le droit d'auteur, et leur redistribution est encadrée par les licences ouvertes du SRD. L'utilisateur importe donc ses propres données, par exemple depuis une source SRD comme [open5e](https://open5e.com), dont le format est pris en charge. Les sorts des personnages de démo n'ont que des résumés originaux, pas le texte du Manuel des joueurs. Le raisonnement complet est dans l'[ADR 0004](docs/adr/0004-json-import-export-open5e-schema.md).
- **Sans compte, vos données restent sur votre appareil** : personnages, sorts et historique de jeu ne quittent pas le navigateur, et l'application n'a pas d'outil de mesure d'audience.
- **Avec un compte**, l'adresse e-mail, les personnages et les sorts sont enregistrés dans une base Supabase hébergée en Europe, où chaque compte n'accède qu'à ses propres documents. Un personnage ou un sort supprimé y reste conservé, marqué comme supprimé. L'historique de jeu reste sur l'appareil. Le code de connexion est envoyé par e-mail avec Resend. Ce qu'un appareil contient déjà n'est envoyé qu'après un accord donné sur cet appareil.
- **Pas de donnée de joueur dans le dépôt.** Ce dépôt public ne contient aucune donnée de joueur : seul le jeu de démo de [`public/demo/`](public/demo) y figure, avec quatre personnages sans nom de joueur ; les modèles de [`public/templates/`](public/templates) sont génériques et vérifiés en CI.
- **Marques.** « Dungeons & Dragons » et « D&D » sont des marques de Wizards of the Coast. Ce projet est indépendant et n'est ni affilié, ni approuvé par Wizards of the Coast.

## Lancer en local

```bash
pnpm install
pnpm dev        # http://localhost:3000
```

Node, dans la version de [`.nvmrc`](.nvmrc), que la CI et Vercel (par `engines.node`) suivent aussi. Avant un commit, `pnpm typecheck`, `pnpm format:check`, `pnpm lint:ci`, `pnpm test` et `pnpm build` doivent passer : c'est ce que vérifie la CI. Les conventions de travail sont dans [`CLAUDE.md`](CLAUDE.md).

## Licence

Code sous [licence MIT](LICENSE). Elle couvre le code de ce dépôt ; elle ne donne aucun droit sur les contenus de Wizards of the Coast, qui n'y figurent pas.

## Contact

Projet de [Bruno Schvartz](https://brunoschvartz.dev), développeur front-end React / TypeScript — [LinkedIn](https://www.linkedin.com/in/bruno-schvartz).
