# Accessibilité : couverture RGAA et checklist de tests manuels

Ce document dit **ce que les outils vérifient, ce qu'ils ne voient pas, et comment tester le reste à
la main**, gratuitement. Ce n'est **pas une déclaration de conformité** : « aucune violation
détectée » ne veut pas dire « conforme ». La stratégie et le choix de publier ou non une déclaration
sont dans l'ADR de stratégie accessibilité ([0074](adr/0074-accessibility-strategy.md)).

Référentiel : WCAG 2.2 AA, avec le RGAA 4.1.2 (aligné WCAG 2.1) comme grille de lecture jusqu'au
RGAA 5. Les nouveautés de WCAG 2.2 que le RGAA 4.1.2 ne couvre pas (focus non masqué, taille des
cibles, saisie redondante…) sont suivies par la checklist de `.claude/kit/a11y.md`.

## Ce qui est automatisé

| Couche                                                     | Quand                            | Ce qu'elle voit                                                                                                                                    | Ce qu'elle ne voit pas                                                                           |
| ---------------------------------------------------------- | -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Lint `jsx-a11y` (preset `strict`)                          | pré-commit, `lint:ci` (bloquant) | ARIA invalide, `alt` manquant, gestionnaires sans clavier, liens vides, `tabindex` positif                                                         | le rendu : contraste, ordre de focus, landmarks calculés                                         |
| axe-core dans Vitest (`*.a11y.test.tsx`)                   | `test`                           | structure et ARIA de chaque composant                                                                                                              | contraste, mise en page, cibles (pas de moteur de rendu dans jsdom)                              |
| Contraste des tokens (`design-tokens.a11y.test.ts`)        | `test`                           | chaque paire de couleurs du design system, clair et sombre                                                                                         | l'opacité ajoutée par une classe, les couleurs écrites en dur                                    |
| Anneau de focus des thèmes (`theme-contrast.a11y.test.ts`) | `test`                           | `--ring` de chaque thème de personnage sur `--background`, `--card` et `--popover`, à 3:1                                                          | les surfaces translucides, mesurées en pixels (commentaire de `globals.css`)                     |
| axe-core + Playwright (`e2e/a11y.spec.ts`)                 | `test:e2e`, CI                   | WCAG 2.2 AA et bonnes pratiques sur le rendu, reflow 320 px, focus visible (arrêts de tabulation, cible focalisée par script), titres, `lang`, 404 | le texte des SVG, le lecteur d'écran, la pertinence des textes, les pages derrière une connexion |

Pages couvertes par les tests e2e : celles de `e2e/routes.ts` (`/`, `/spells`, `/changelog`,
`/offline`), plus la 404. Celles qui n'existent qu'avec un projet Supabase dans le build
(`SUPABASE_ROUTES` : `/account`), et l'accueil avec son lien « Compte », sont auditées par le job
`supabase`, sur la base locale ; l'étape du code de `/account` y a aussi son audit axe
(`e2e/account.spec.ts`). Pas encore couvertes : la fiche et l'édition de personnage
(`/characters/[id]`, `/characters/[id]/edit`), qui n'affichent un personnage que s'il existe dans le
`localStorage` du navigateur de test, voir
[#182](https://github.com/TwelveLab12/dnd-character-manager/issues/182). En attendant, le bloc
« états de focus » de `e2e/a11y.spec.ts` charge la démo (`/?demo=1`, un personnage par thème) et y
mesure l'indicateur de focus des champs numériques de l'édition, d'une case cochée, d'un
interrupteur activé et du bouton « Supprimer » des dialogues de confirmation, ainsi que, en
contraste forcé, celui des boutons « Détails » posés sur une carte : ce n'est pas le parcours
complet (axe, reflow, titres, chaque arrêt de tabulation).

## Couverture RGAA 4.1.2 par thématique

« Sur ce projet » : _applicable_, _non applicable_ (dire pourquoi, à revoir si ça change) ou _à
arbitrer_. Les mentions « à arbitrer » ne sont pas des défauts confirmés : ce sont des points où la
lecture du RGAA laisse une marge, à trancher en connaissance de cause.

| Thème                    | Automatique                                     | Lecture du code                                                                        | Test manuel                                                                   | Sur ce projet |
| ------------------------ | ----------------------------------------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------- |
| 1. Images                | `alt-text`, axe `image-alt`                     | `alt` pertinents, décoratives en `alt=""`, SVG informatifs nommés                      | pertinence des alternatives (1.3)                                             | à évaluer     |
| 2. Cadres                | axe `frame-title`                               | `title` des `iframe`                                                                   | —                                                                             | à évaluer     |
| 3. Couleurs              | axe `color-contrast`, test des tokens           | pas d'information par la couleur seule                                                 | 3.1, contrastes au survol, au focus, dans les SVG                             | à évaluer     |
| 4. Multimédia            | —                                               | sous-titres, transcriptions, contrôles                                                 | lecture des médias                                                            | à évaluer     |
| 5. Tableaux              | axe (en-têtes de cellules)                      | `<th>`, `scope`, `caption`                                                             | en-têtes annoncés au lecteur d'écran                                          | à évaluer     |
| 6. Liens                 | `anchor-is-valid`, axe `link-name`              | intitulés explicites, liens à icône nommés                                             | intitulés compris hors contexte, nouvelle fenêtre signalée                    | à évaluer     |
| 7. Scripts               | règles de gestionnaires, axe `aria-*`           | composants natifs ou primitives de la bibliothèque UI, focus rendu, messages de statut | composants au clavier et au lecteur d'écran                                   | à évaluer     |
| 8. Éléments obligatoires | axe `html-has-lang`, `document-title`           | `lang`, un titre par route                                                             | pertinence des titres (8.6), validité HTML (8.2), changements de langue (8.7) | à évaluer     |
| 9. Structuration         | axe `heading-order`, `landmark-*`, `list`       | plan des titres, repères, listes                                                       | plan et repères au lecteur d'écran                                            | à évaluer     |
| 10. Présentation         | axe `target-size`, reflow 320 px, focus visible | focus global, `prefers-reduced-motion`, cibles                                         | zoom 200 % (10.4), espacement du texte (10.12)                                | à évaluer     |
| 11. Formulaires          | axe `label`                                     | labels, erreurs reliées et annoncées, saisie conservée                                 | parcours complet avec erreurs                                                 | à évaluer     |
| 12. Navigation           | axe `bypass`, `skip-link`                       | lien d'évitement, navigations nommées                                                  | ordre de tabulation (12.8), pièges (12.9)                                     | à évaluer     |
| 13. Consultation         | —                                               | pas de limite de temps ni d'ouverture sans action                                      | orientation (13.9), contenus au survol                                        | à évaluer     |

## Checklist de tests manuels

À faire au fil des évolutions, surtout après un changement de structure, de navigation ou de
composant interactif. Outils gratuits : [NVDA](https://www.nvaccess.org/) (Windows) ou VoiceOver
(macOS/iOS), les DevTools de Firefox et Chrome,
[Colour Contrast Analyser](https://www.tpgi.com/color-contrast-checker/), le
[validateur HTML du W3C](https://validator.w3.org/).

### 1. Clavier seul

Tab, Maj+Tab, Entrée, Espace, Échap, flèches.

- Le premier Tab affiche le lien d'évitement ; Entrée amène dans le contenu principal.
- Le focus est visible à chaque étape, y compris quand un script le déplace (titre, message), et
  jamais caché derrière un en-tête collant (Safari en priorité).
- L'ordre de tabulation suit l'ordre visuel ; aucun piège.
- Menus, modales, onglets : ouverture au clavier, Échap ferme **et rend le focus** au déclencheur.
- Zones défilantes (tableaux, code, schémas) : Tab les atteint, les flèches les font défiler.

### 2. Zoom et reflow

- Zoom 200 % puis 400 % (≈ 320 px de large) : pas de défilement horizontal de la page, rien de
  masqué ni de superposé.
- Firefox, « Zoom texte seul » : le texte reste lisible, rien ne se chevauche.
- Espacement du texte (bookmarklet « Text Spacing ») : aucune perte de contenu.

### 3. Lecteur d'écran

- Liste des titres : plan cohérent, du `h1` aux niveaux inférieurs.
- Repères : bannière, navigation(s) nommée(s), contenu principal, pied de page.
- Contrôles à icône : nom stable, état annoncé (développé, coché…).
- Listes annoncées comme listes ; tableaux avec en-têtes ; SVG informatifs décrits.
- Messages d'erreur et de statut annoncés sans déplacer le focus inutilement.

### 4. Contraste

À mesurer là où les outils ne voient pas : états de survol et de focus, texte et tracés des SVG,
couleurs avec transparence, toute nouvelle paire de couleurs (texte ≥ 4.5:1, grand texte et
éléments d'interface ≥ 3:1).

### 5. Mouvement réduit

DevTools › Rendering › « Emulate CSS media feature prefers-reduced-motion: reduce » : aucune
animation non essentielle, les ancres sautent sans défilement animé.

### 6. HTML

Passer le HTML rendu d'une page dans le validateur du W3C (RGAA 8.2).

## Ce que les outils ne voient pas

- Le texte et les tracés des SVG (contraste « à vérifier » pour axe).
- Le focus réel, l'usage au lecteur d'écran, l'usage tactile sur mobile.
- La pertinence des textes : intitulés de liens, alternatives, titres de pages.

## Essais manuels

Chaque essai fait à la main est daté, avec son environnement, ce qu'il a vérifié et ce qu'il n'a
pas vérifié. Ce n'est pas un audit : un essai sans défaut constaté ne vaut pas déclaration de
conformité.

### Compte et synchronisation, 15/12/2026 ([#262](https://github.com/TwelveLab12/dnd-character-manager/issues/262))

- **Environnement :** NVDA (version non relevée) avec Zen, un navigateur basé sur Firefox, sous
  Windows ; serveur de dev et base Supabase locale. Mode navigation, lecture automatique au
  chargement coupée.
- **Pages :** `/account` dans ses cinq états (déconnecté, code, accord, connecté, hors ligne), et
  l'accueil avec un compte connecté.

#### Lecteur d'écran : sans défaut constaté, sauf #268

- Demande et saisie du code : les erreurs (« Saisissez votre adresse e-mail. », « Le code compte 6
  chiffres. ») sont annoncées, et le champ se dit invalide.
- Après le code, le focus va au titre de la question d'accord, sans autre annonce.
- La question d'accord se lit dans l'ordre, y compris la suppression faite sur l'appareil et
  l'avertissement « déjà synchronisé avec un autre compte ».
- Les descriptions du champ du code et des boutons de l'accord sont exposées : NVDA les lit avec
  sa touche + Tab.
- Après « Réunir avec mon compte », le focus va au titre « Connecté ». La fin de l'envoi est
  annoncée : « Vos personnages et vos sorts sont synchronisés avec ce compte. »
- « Synchroniser maintenant » annonce « Synchronisation terminée. » à chaque appui.
- La coupure et le retour du réseau sont annoncés, sur `/account` comme sur l'accueil. Hors ligne,
  « Synchroniser maintenant » est dit indisponible. Le lien « Compte » de l'accueil porte l'état
  (« synchronisé », « hors ligne »).
- Déconnexion et refus de l'accord : le focus va au titre « Se connecter », sans annonce de
  synchronisation.

#### Clavier seul : sans défaut constaté

Lien d'évitement, ordre de tabulation, focus visible (titres focalisés par script compris), aucun
piège ; hors ligne, le bouton inactif reste focalisable.

#### Zoom 200 % et 400 % : sans défaut constaté

Ni défilement horizontal, ni texte masqué ou superposé, dans les cinq états.

#### Défaut

[#268](https://github.com/TwelveLab12/dnd-character-manager/issues/268) : la confirmation d'envoi
du code n'est pas annoncée à l'arrivée sur le champ du code.

#### Observations, sans défaut

- En mode navigation, NVDA ne lit pas d'office la description d'un bouton atteint avec Tab. Les
  phrases qu'elle reprend sont visibles juste au-dessus des boutons de l'accord.
- Les sections nommées par leur titre (« Se connecter », « Synchronisation ») s'annoncent comme des
  régions : c'est voulu.
- Sur la base locale, les messages d'attente (« Envoi du code… », « Vérification du code… »,
  « Déconnexion… ») ne s'entendent pas : l'action finit avant. Le déplacement du focus dit le
  résultat.

#### Non vérifié

- VoiceOver et TalkBack ; NVDA avec Chrome ou Edge.
- Un réseau lent, où les messages d'attente comptent (voir aussi
  [#264](https://github.com/TwelveLab12/dnd-character-manager/issues/264)).
- Le contraste élevé de Windows ; le zoom sur mobile.
- Sur l'accueil, NVDA a dit « cliquable » sans qu'on sache sur quel élément (RGAA 7.1 si un élément
  non interactif est exposé comme cliquable). Aucun `onClick` ni écouteur de clic du code de la page
  n'est posé sur un élément non interactif, ce qui n'exclut pas un écouteur posé par une
  bibliothèque. Pour l'identifier : se placer sur l'élément annoncé, puis NVDA+F1.

## Écarts ouverts

Chaque défaut trouvé à la main devient une issue (type + label `accessibility`) listée ici tant
qu'elle est ouverte. Relevés par la revue `a11y-reviewer` de
[#181](https://github.com/TwelveLab12/dnd-character-manager/issues/181) :

- [#235](https://github.com/TwelveLab12/dnd-character-manager/issues/235) — champs de saisie : la
  bordure `--input` translucide contraste à environ 1,5:1 sur le fond, sous les 3:1 attendus (WCAG
  1.4.11, RGAA 3.3). Relevé par la revue `a11y-reviewer` de #234.
- [#183](https://github.com/TwelveLab12/dnd-character-manager/issues/183) — indicateur de focus des
  pages de personnage (RGAA 10.7, WCAG 2.4.7 et 1.4.11) : les halos translucides sont remplacés par
  l'anneau global, et une mesure manuelle de tous les arrêts de tabulation de la démo ne trouve plus
  d'indicateur sous 3:1 hors du masquage de #184. Reste ouvert tant qu'aucun test du dépôt ne
  parcourt ces pages (#182).
- [#184](https://github.com/TwelveLab12/dnd-character-manager/issues/184) — fiche en mode jeu : le
  bandeau `CombatSummary` collant masque l'élément focalisé en tabulant vers l'avant, reproduit
  sur les boutons de PV et les liens « Modifier… » (WCAG 2.4.11).
- [#185](https://github.com/TwelveLab12/dnd-character-manager/issues/185) — pages de personnage :
  pas de `h1` dans les états « Chargement » et « Personnage introuvable » (RGAA 9.1).
- [#186](https://github.com/TwelveLab12/dnd-character-manager/issues/186) — journal : le focus n'est
  pas rendu à la note après Annuler, Enregistrer ou Supprimer (WCAG 2.4.3).
- [#187](https://github.com/TwelveLab12/dnd-character-manager/issues/187) — titre d'onglet générique
  sur la fiche et l'édition : il ne nomme pas le personnage (RGAA 8.6, à arbitrer).

Relevé en mesurant les indicateurs de focus de
[#183](https://github.com/TwelveLab12/dnd-character-manager/issues/183) :

- [#203](https://github.com/TwelveLab12/dnd-character-manager/issues/203) — thèmes de personnage :
  texte rouge (`--destructive`) sous 4,5:1 sur les fonds du thème (RGAA 3.2, WCAG 1.4.3).

Relevés par la revue `a11y-reviewer` de
[la PR #205](https://github.com/TwelveLab12/dnd-character-manager/pull/205) :

- [#206](https://github.com/TwelveLab12/dnd-character-manager/issues/206) — `aria-controls` vers un
  panneau absent du DOM quand il est fermé, groupes radio sans navigation aux flèches (RGAA 7.1,
  WCAG 2.1.1 et 4.1.2).
- [#207](https://github.com/TwelveLab12/dnd-character-manager/issues/207) — indicateur de focus
  invisible en contraste forcé : bouton shadcn de base, cartes de sort (RGAA 10.7, WCAG 2.4.7).

Relevé par la revue `a11y-reviewer` de
[la PR #239](https://github.com/TwelveLab12/dnd-character-manager/pull/239) :

- [#240](https://github.com/TwelveLab12/dnd-character-manager/issues/240) — aperçu d'import : zone
  défilante inatteignable au clavier, tableau sans en-têtes ni titre, récapitulatif d'après import
  non annoncé (RGAA 5.4, 7.3 et 7.5 ; WCAG 1.3.1, 2.1.1 et 4.1.3).

Relevé en préparant [#257](https://github.com/TwelveLab12/dnd-character-manager/issues/257) :

- [#258](https://github.com/TwelveLab12/dnd-character-manager/issues/258) — liste des personnages et
  bibliothèque de sorts : après une suppression confirmée, le focus tombe sur la page (WCAG 2.4.3,
  RGAA 12.8).

Relevés pendant l'essai du compte de
[#262](https://github.com/TwelveLab12/dnd-character-manager/issues/262) :

- [#264](https://github.com/TwelveLab12/dnd-character-manager/issues/264) — un long envoi :
  l'icône de synchronisation s'arrête après cinq tours, comme le demandent WCAG 2.2.2 et RGAA 13.8,
  et rien de visible sur l'accueil ne dit ensuite que l'envoi continue. Une amélioration plutôt
  qu'une non-conformité : l'état reste dans la forme de l'icône et dans le nom du lien « Compte ».
- [#268](https://github.com/TwelveLab12/dnd-character-manager/issues/268) — connexion : la
  confirmation d'envoi du code n'est pas annoncée à l'arrivée sur le champ du code (RGAA 7.5,
  WCAG 4.1.3).

## Tenir ce document à jour

- Remplir la colonne « Sur ce projet » au premier audit (`/claude-kit:a11y-audit`), puis à chaque
  changement qui la modifie (premier formulaire, premier média…).
- Noter chaque essai fait à la main dans « Essais manuels » : date, environnement, ce qui n'a pas
  été vérifié.
- Retirer un écart quand son issue est fermée.
- À revoir à la publication du RGAA 5.
