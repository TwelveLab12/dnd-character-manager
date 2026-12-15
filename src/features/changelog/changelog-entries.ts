/**
 * Nouveautés de l'application, pour les joueurs (docs/adr/0058) : une entrée par évolution
 * fonctionnelle livrée, la plus récente en premier. Toute PR qui change ce qu'un joueur voit ou
 * peut faire ajoute son entrée ici.
 */
export interface ChangelogEntry {
  /** Identifiant stable et unique : sert à savoir si l'entrée a déjà été vue. */
  id: string;
  /** Date de mise en ligne, « AAAA-MM-JJ ». */
  date: string;
  title: string;
  /** Ce qui change, du point de vue du joueur. */
  changes: string[];
  /** Ce que le joueur doit éventuellement faire après la mise à jour. */
  action?: string;
}

export const CHANGELOG: readonly ChangelogEntry[] = [
  {
    id: "2026-12-15-account-sync",
    date: "2026-12-15",
    title: "Un compte pour retrouver vos personnages sur tous vos appareils",
    changes: [
      "Un compte, facultatif, retrouve vos personnages et vos sorts sur tous vos appareils. Sans compte, rien ne change : tout reste sur l’appareil.",
      "Avec un compte, une fiche modifiée sur un appareil arrive sur les autres, journal compris. Un sort importé, modifié ou supprimé aussi.",
      "L’application marche toujours hors ligne : vos modifications partent au retour du réseau.",
      "Si la même fiche est modifiée sur deux appareils, c’est la version modifiée en dernier qui est gardée, en entier : les deux ne se combinent pas.",
      "L’historique du mode jeu (bouton « Historique ») reste sur chaque appareil.",
      "Les comptes s’ouvrent pour l’instant sur invitation. On se connecte depuis « Compte », sur l’accueil, avec un code reçu par e-mail : aucun mot de passe.",
    ],
    action:
      "Avec un compte, connectez-vous d’abord sur l’appareil dont vous voulez garder la bibliothèque de sorts : en cas de doute, ses sorts l’emportent sur ceux des autres appareils. Répondez à sa question « Réunir cet appareil et votre compte ? » avant de connecter les autres. Les personnages de démo et leurs 162 sorts partent vers le compte comme les vôtres : ne les chargez pas sur un appareil connecté. Sur un appareil qui les a déjà, répondez « Ne pas synchroniser cet appareil » pour l’instant.",
  },
  {
    id: "2026-12-11-import-older-version",
    date: "2026-12-11",
    title: "Import : une fiche plus ancienne est signalée",
    changes: [
      "Dans l’aperçu d’un import, une fiche plus ancienne que celle de cet appareil est signalée : elle la remplacera quand même, ce qui permet de revenir à une sauvegarde.",
      "Une fiche identique à celle de l’appareil n’est plus réécrite, ni comptée parmi les mises à jour.",
    ],
  },
  {
    id: "2026-11-20-focus-character-pages",
    date: "2026-11-20",
    title: "Repère de focus visible sur les fiches de personnage",
    changes: [
      "Au clavier, l’anneau net et bien contrasté entoure désormais aussi les contrôles de la fiche et de la configuration d’un personnage, quel que soit son thème : compteurs, emplacements de sorts, jets contre la mort, cartes, onglets…",
      "Les champs numériques (niveau, caractéristiques, bonus de CA) affichent un repère quand on les atteint avec Tab : avant, rien ne signalait qu’ils avaient le focus.",
      "Une case cochée ou un interrupteur activé (objet équipé, sort préparé) reste repérable quand il a le focus.",
      "Dans les confirmations de suppression, le bouton « Supprimer » est clairement entouré quand il a le focus.",
    ],
  },
  {
    id: "2026-11-09-focus-ring",
    date: "2026-11-09",
    title: "Repère de focus plus visible au clavier",
    changes: [
      "Au clavier, l’élément atteint avec Tab est entouré d’un anneau net et bien contrasté, notamment les liens et le lien « Mes personnages ».",
    ],
  },
  {
    id: "2026-10-15-keyboard-navigation",
    date: "2026-10-15",
    title: "Clavier, titres d’onglet et bibliothèque sur téléphone",
    changes: [
      "Au clavier, la première pression sur Tab fait apparaître un lien « Aller au contenu principal », qui mène directement au contenu de la page.",
      "Chaque page a son propre titre d’onglet (Mes personnages, Bibliothèque de sorts, Nouveautés, Fiche de personnage…) : plus facile à repérer parmi vos onglets, et annoncé par les lecteurs d’écran.",
      "Bibliothèque de sorts sur téléphone : les boutons Exporter et Importer passent à la ligne au lieu de faire déborder la page sur le côté.",
    ],
  },
  {
    id: "2026-10-01-demo-data",
    date: "2026-10-01",
    title: "Personnages de démo",
    changes: [
      "Liste vide ? Le bouton « Charger les personnages de démo » ajoute quatre personnages de niveau 3 (clerc, barbare, moine, druide) avec leurs sorts, pour découvrir l’application sans rien saisir.",
      "Les personnages de démo ne remplacent jamais les vôtres : ils s’ajoutent à côté et se suppriment comme n’importe quel personnage.",
    ],
  },
  {
    id: "2026-09-27-adventurer-journal",
    date: "2026-09-27",
    title: "Journal de l’aventurier",
    changes: [
      "Mode jeu : un nouveau bouton livre, dans l’en-tête, ouvre votre journal depuis n’importe quel onglet, pour noter ce que le MJ vous révèle (noms, lieux, indices, rendez-vous).",
      "Pas besoin de démarrer quoi que ce soit : votre première note du jour crée la session du jour. Un point doré sur le bouton indique qu’elle est en cours.",
      "Sessions et notes s’affichent de la plus récente à la plus ancienne. Les sessions passées sont repliées ; dépliez-en une pour la compléter.",
      "Touchez une note pour la corriger ou la supprimer. Le crayon d’une session change sa date et son titre, ou la supprime.",
      "Vous prenez vos notes sur papier ? « + Session » crée une session à la date de la partie : elle se range et se numérote à sa place.",
    ],
  },
  {
    id: "2026-09-27-install-prompt-fix",
    date: "2026-09-27",
    title: "Invitation à installer : « Ne plus me demander » respecté",
    changes: [
      "L’invitation à installer l’application ne réapparaît plus quelques instants après avoir coché « Ne plus me demander ».",
      "« Plus tard » tient désormais jusqu’à votre prochaine visite, même quand vous changez de page.",
    ],
  },
  {
    id: "2026-09-27-wild-shape",
    date: "2026-09-27",
    title: "Forme sauvage",
    changes: [
      "Configuration, onglet Capacités : enregistrez les bêtes de votre druide (FP, For/Dex/Con, CA, PV, vitesses, attaques, notes). Les formes que votre niveau n’autorise pas encore sont signalées.",
      "Vous pouvez aussi importer vos formes depuis un fichier JSON (bouton « Importer » de la section). Une forme déjà présente est mise à jour, pas dupliquée.",
      "Onglet Combat, carte Forme sauvage : vos formes favorites (étoile) sont à portée de main. « Toutes les formes » ouvre un panneau avec recherche, filtre par FP et le détail de chaque bête.",
      "« Devenir » vous transforme. La CA, la vitesse, l’initiative, les caractéristiques physiques et les attaques deviennent celles de la bête.",
      "Les PV affichés sont ceux de la bête. À 0, vous reprenez votre forme et le surplus de dégâts passe sur vos propres PV.",
      "En Forme sauvage, les sorts ne peuvent pas être lancés, mais la concentration continue. Se transformer met fin à l’Entité symbiotique et à Gourdin magique.",
      "« Reprendre ma forme » vous ramène à votre forme normale, comme un repos long.",
    ],
    action:
      "Druides : ajoutez vos formes habituelles dans la configuration, onglet Capacités, avant la prochaine partie.",
  },
  {
    id: "2026-09-27-symbiotic-entity",
    date: "2026-09-27",
    title: "Cercle des spores : Entité symbiotique et Halo de spores",
    changes: [
      "« Utiliser » sur l’Entité symbiotique (carte Forme sauvage) l’active vraiment : une Forme sauvage dépensée et 4 PV temporaires par niveau (les plus élevés sont gardés).",
      "Pendant l’Entité, vos attaques d’arme au corps à corps infligent +1d6 dégâts nécrotiques. C’est affiché sur l’arme, et l’attaque guidée lance ou demande ce dé en plus (doublé sur un critique).",
      "Le Halo de spores est rappelé sous la carte Forme sauvage, avec son dé et le DD. Son dé est lancé deux fois pendant l’Entité.",
      "L’Entité prend fin quand ses PV temporaires tombent à 0, avec « Mettre fin » ou après un repos. Une pastille « Symbiose » s’affiche en haut de la fiche tant qu’elle est active.",
    ],
  },
  {
    id: "2026-09-27-shillelagh",
    date: "2026-09-27",
    title: "Gourdin magique",
    changes: [
      "Lancer Gourdin magique depuis l’onglet Sorts enchante le gourdin ou le bâton que vous tenez en main.",
      "Vous pouvez aussi le lancer depuis le panneau de l’arme (onglet Combat), si votre personnage connaît le sort.",
      "Tant que le sort dure, l’attaque et les dégâts utilisent votre Sagesse au lieu de la Force, et le dé passe à d8 : fiche, attaque guidée et « Pourquoi ? » en tiennent compte.",
      "Le sort prend fin avec « Mettre fin », quand l’arme quitte votre main ou après un repos.",
    ],
    action:
      "Votre arme doit s’appeler « Gourdin » ou « Bâton » (ou club, quarterstaff) pour être reconnue.",
  },
  {
    id: "2026-09-27-back-link-and-tabs",
    date: "2026-09-27",
    title: "Navigation plus fluide",
    changes: [
      "Le retour « Mes personnages » est un vrai bouton avec icône, bien séparé du titre, sur toutes les pages.",
      "« Modifier » depuis la fiche ouvre l’onglet équivalent de la configuration, et « Voir la fiche » ramène à l’onglet équivalent du mode jeu. Par exemple, Sorts ouvre Sorts ; Combat et Notes correspondent à Général.",
      "L’onglet ouvert est conservé si vous rechargez la page ou revenez en arrière.",
    ],
  },
  {
    id: "2026-09-27-exhaustion",
    date: "2026-09-27",
    title: "Épuisement",
    changes: [
      "Onglet Combat : un compteur « Épuisement » (0 à 6) sur la ligne de la concentration et des repos.",
      "Dès le niveau 1, un encadré sous les PV liste les effets actifs, qui se cumulent.",
      "Les effets sont appliqués : vitesse divisée par 2 (niveau 2) puis à 0 (niveau 5), PV max divisés par 2 (niveau 4, PV actuels ramenés au maximum), mort au niveau 6.",
      "Attaque guidée en désavantage dès le niveau 3. L’onglet Caractéristiques rappelle le désavantage aux tests (niveau 1) et aux sauvegardes (niveau 3).",
      "Un repos long retire un niveau si le personnage a mangé et bu (case cochée par défaut).",
    ],
  },
  {
    id: "2026-09-27-rest-resets",
    date: "2026-09-27",
    title: "Repos plus fidèles aux règles",
    changes: [
      "Repos long : le sommeil met fin à la concentration, les PV temporaires disparaissent et les effets de CA activés à la main (Armure du mage…) prennent fin.",
      "Repos court : il dure une heure, donc la concentration prend fin. Cochez « Garder la concentration » pour un sort plus long (Maléfice à haut niveau…).",
      "Avant de confirmer un repos long, la liste de ce qui va prendre fin s’affiche.",
    ],
    action:
      "Après un repos long, réactivez les effets que vous relancez au réveil (Armure du mage…).",
  },
  {
    id: "2026-09-27-install-prompt",
    date: "2026-09-27",
    title: "Invitation à installer l’application",
    changes: [
      "Si l’application n’est pas installée, un message propose de l’installer : bouton « Installer » sur Chrome, Edge et Android, explication du menu Partager sur iPhone et iPad.",
      "Cochez « Ne plus me demander » pour ne plus le voir sur cet appareil. « Plus tard » le repousse à votre prochaine visite.",
    ],
  },
  {
    id: "2026-09-27-fullscreen-everywhere",
    date: "2026-09-27",
    title: "Plein écran sur toutes les pages",
    changes: [
      "Le bouton plein écran est désormais en haut à droite de chaque page : accueil, bibliothèque de sorts, Nouveautés, configuration et fiche d’un personnage.",
      "Vous pouvez entrer dans le plein écran ou en sortir où que vous soyez, sans revenir sur une fiche.",
    ],
  },
  {
    id: "2026-09-27-attack-action",
    date: "2026-09-27",
    title: "Attaquer avec une arme",
    changes: [
      "Onglet Combat : touchez une arme, le panneau s’ouvre sur un bloc « Attaquer ».",
      "Jet d’attaque normal, avec avantage ou avec désavantage : l’application lance le d20, ou vous saisissez votre dé et elle ajoute les bonus.",
      "Le calcul est détaillé (d20 + caractéristique + maîtrise + arme magique…), et « Pourquoi ? » explique chaque bonus : Force ou Dextérité, maîtrise, finesse, main secondaire…",
      "Indiquez la CA de la cible si vous la connaissez : l’application dit Touché ou Raté. Sinon, répondez selon ce qu’annonce le MJ.",
      "Dégâts lancés ou saisis, avec leurs bonus (Rage, magie…). Sur un 20 naturel, les dés sont doublés, pas les bonus.",
      "Chaque attaque est notée dans l’historique.",
    ],
  },
  {
    id: "2026-09-27-activity-log",
    date: "2026-09-27",
    title: "Historique des actions",
    changes: [
      "Le bouton horloge de l’en-tête du mode jeu, présent sur tous les onglets, ouvre l’historique du personnage.",
      "Tout y est noté avec l’avant → après : dégâts, soins, PV temporaires, dés de vie, jets contre la mort, sorts lancés, emplacements, ressources, capacités, rage, concentration, équipement, quantités, bourse, repos.",
      "Les actions répétées rapidement (plusieurs −1 PV d’affilée…) sont regroupées en une seule ligne.",
      "Classement par jour et filtres par catégorie. Conservation au choix : 7, 30 (par défaut) ou 90 jours, ou illimitée, 1 000 entrées au plus. Un bouton « Vider » efface tout.",
      "L’historique reste sur l’appareil : il n’est pas inclus dans les exports.",
    ],
  },
  {
    id: "2026-09-27-death-saves",
    date: "2026-09-27",
    title: "Jets contre la mort",
    changes: [
      "À 0 PV, un panneau « Mourant » apparaît dans l’onglet Combat : trois cases de réussites, trois d’échecs.",
      "Lancez le d20 depuis l’application ou saisissez le résultat de votre dé : 10+ réussite, 1 naturel deux échecs, 20 naturel 1 PV.",
      "Trois réussites ou le bouton « Stabiliser » (Médecine, trousse de soins, Épargner les mourants) rendent le personnage stabilisé ; trois échecs, il est mort.",
      "Un dégât subi à 0 PV coche un échec, et tout soin remet les jets à zéro. Les cases se cochent aussi à la main (coup critique, erreur…).",
    ],
  },
  {
    id: "2026-09-27-hit-dice",
    date: "2026-09-27",
    title: "Dés de vie",
    changes: [
      "Onglet Combat : une pastille « Dés de vie » sous les PV indique les dés restants et leur type (ex : 3/5 d10).",
      "Repos court : dépensez vos dés un par un, lancés par l’application ou avec le résultat de votre propre dé. Chacun rend son résultat + votre modificateur de Constitution, sans dépasser les PV max. Rien n’est dépensé si vous annulez.",
      "Repos long : en plus des PV, vous récupérez des dés de vie à hauteur de la moitié de votre niveau (au moins 1).",
    ],
    action:
      "Tous vos dés de vie sont disponibles au départ : si votre personnage en a déjà dépensé, faites un repos court en les rejouant ou attendez votre prochain repos long.",
  },
  {
    id: "2026-09-27-changelog",
    date: "2026-09-27",
    title: "Page « Nouveautés »",
    changes: [
      "Cette page liste les évolutions de l’application. Une pastille sur le bouton « Nouveautés » de l’accueil signale ce que vous n’avez pas encore vu.",
    ],
  },
  {
    id: "2026-09-27-weapon-grip",
    date: "2026-09-27",
    title: "Prise d’une arme en main",
    changes: [
      "Une arme en main se tient en main principale, en main secondaire ou à deux mains, au choix sous « En main » dans l’inventaire.",
      "Une arme polyvalente (épée longue, bâton, lance…) tenue à deux mains utilise son dé à deux mains et libère le bouclier ou l’arme secondaire.",
      "L’onglet Combat n’affiche plus que les dégâts de la prise choisie. Une arme prête garde ses deux valeurs.",
      "« Secondaire » reste visible, grisée avec sa raison, quand l’arme ne peut pas être tenue en main secondaire.",
    ],
    action:
      "Vos armes polyvalentes équipées sont en main principale : choisissez « Deux mains » pour celles que votre personnage tient à deux mains.",
  },
  {
    id: "2026-09-25-weapons-rage-value",
    date: "2026-09-25",
    title: "Armes prêtes, Rage et valeur des objets",
    changes: [
      "Une arme peut être rangée dans le sac, prête à dégainer (à la ceinture) ou en main. Les armes prêtes apparaissent en combat, à part.",
      "Une arme prête épuisée (quantité 0) n’apparaît plus dans les attaques.",
      "Barbare : état « En rage », avec son bonus aux dégâts appliqué aux attaques concernées.",
      "Valeur marchande des objets (po, pa, pc…) dans l’inventaire.",
    ],
  },
  {
    id: "2026-09-25-races-classes",
    date: "2026-09-25",
    title: "Nouvelles races, classes et thèmes",
    changes: [
      "Races : Demi-elfe, Nain des collines, Tieffelin.",
      "Classes : Moine, Barbare. Druide : réserve de Forme sauvage et Cercle des spores.",
      "Nouveaux thèmes visuels : « Ombreflore », « Ki infernal ».",
    ],
  },
  {
    id: "2026-09-25-install-offline",
    date: "2026-09-25",
    title: "Installable et hors ligne",
    changes: [
      "L’application s’installe sur l’écran d’accueil (téléphone, tablette, ordinateur).",
      "Elle fonctionne sans connexion une fois ouverte au moins une fois.",
    ],
  },
  {
    id: "2026-09-25-detail-sheets",
    date: "2026-09-25",
    title: "Panneaux de détail",
    changes: [
      "Toucher un sort, une capacité, un don, un objet ou une attaque ouvre son détail complet.",
      "Les panneaux se ferment en glissant vers le bas.",
    ],
  },
  {
    id: "2026-09-24-play-mode",
    date: "2026-09-24",
    title: "Mode jeu et configuration repensés",
    changes: [
      "Onglet « Combat » avec un résumé toujours visible : PV, CA, ressources, attaques.",
      "Lancer et préparer ses sorts depuis l’onglet Sorts, emplacements en jetons, limite de sorts préparés.",
      "Bourse et quantités modifiables depuis l’inventaire du mode jeu.",
      "Bouton plein écran. Onglets de configuration redessinés. Thème « Forge naine ».",
    ],
  },
  {
    id: "2026-09-24-computed-values",
    date: "2026-09-24",
    title: "Valeurs calculées",
    changes: [
      "Classe d’armure, attaques d’armes, jets de sauvegarde, vitesse, initiative et PV max sont calculés d’après les règles 5e (2014).",
      "Emplacements d’équipement et combat à deux armes, propriétés d’armes (deux mains, lancer, armes de moine).",
      "Emplacements de sorts et Canalisation divine calculés selon la classe ; dons et sous-classes connus.",
    ],
  },
  {
    id: "2026-09-23-launch",
    date: "2026-09-23",
    title: "Lancement",
    changes: [
      "Gestion de plusieurs personnages, fiche complète en onglets et mode jeu (PV, repos, concentration, sorts).",
      "Bibliothèque de sorts à importer, import et export des personnages et sauvegarde complète.",
      "Thème visuel par personnage.",
    ],
  },
];

/** Identifiant de la nouveauté la plus récente. */
export const LATEST_CHANGELOG_ID = CHANGELOG[0]?.id;
