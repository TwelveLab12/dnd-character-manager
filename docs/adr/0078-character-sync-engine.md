# 0078 — Moteur de synchronisation : horloge croissante, envoi ignoré relu, import qui restaure

**Statut** : Acceptée

## Contexte

L'[ADR 0075](0075-optional-account-local-first-sync.md) (règle 4) reprend le moteur de
workout-manager et l'adapte à localStorage avec quatre règles (a à d). Décidé le 10/12/2026 dans
#238, au moment de l'écrire.

Faits relevés à l'écriture du moteur :

- Le moteur de workout-manager n'envoie un document que si sa date locale est postérieure à celle
  que le serveur détient. Un appareil en retard d'horloge qui reçoit une version datée de 12 h 05
  et la modifie à 12 h 01 (son heure) produit une version « plus ancienne » : elle ne part jamais,
  et rien ne le signale.
- Le serveur ignore sans erreur une écriture plus ancienne ou de même date, même dans un upsert, et
  ne rend alors aucune ligne (vérifié sur la base locale le 10/12/2026, CLI 3.5.0). Si le curseur de
  lecture a déjà dépassé sa version, l'appareil ne la relit jamais.
- Le schéma des personnages comptait 22 `z.object`, qui retirent les champs inconnus.
- L'import réécrivait aussi les fiches identiques, et ne regardait pas les fiches supprimées.

## Décision

Précise la règle 4 de 0075.

1. **Moteur organisé par sorte (`kind`)** : une sorte déclare comment valider un document reçu et où
   il vit sur l'appareil (`src/lib/sync/`). Seule `character` est enregistrée pour le 19/12 ; une
   autre ne demandera que du code client ([0076](0076-personal-documents-and-group-data.md)).
2. **Date toujours croissante.** Une modification locale (édition, suppression, import qui
   remplace) date le document de max(maintenant, date précédente + 1 ms) : `nextUpdatedAt`
   (`src/domain/document-clock.ts`). Une modification gagne toujours sur la version dont elle part.
   Tout nouveau chemin d'écriture passe par là.
3. **Un envoi ignoré fait relire ce seul document**, qui est ensuite appliqué selon les règles b et
   c. Les appareils convergent même quand le curseur a dépassé la version du serveur. Un document
   est à envoyer quand sa date diffère de celle que le serveur détient, pas seulement quand elle est
   postérieure.
4. **`looseObject` sur tout l'arbre du schéma des personnages**, à la réception comme à l'import :
   une seule normalisation (règle 3 de [`docs/architecture.md`](../architecture.md)).
5. **Règle d précisée** : une fiche qui en remplace une de l'appareil, supprimée comprise, est datée
   de l'instant de l'import (décision 2) ; une fiche identique n'est pas réécrite ; une fiche
   nouvelle garde sa date ; une fiche importée n'est jamais supprimée. L'aperçu signale une mise à
   jour plus ancienne que la version de l'appareil.
6. **Moments de synchronisation** : au démarrage, après chaque écriture locale (regroupées sur
   1 s), au retour du réseau, au retour sur l'application, et à la demande. Ni Realtime ni passe
   périodique.

Garde-fous du moteur :

- quand le stockage local existe mais ne se lit pas (corrompu, ou d'une version plus récente),
  le moteur ne lit ni n'écrit ;
- un document refusé par le serveur (plus de 1 Mo, contrainte) est écarté sans bloquer les autres,
  et ne repart qu'une fois modifié ;
- un document reçu illisible pour cette version est écarté, puis relu à chaque passe : il arrive
  dès que l'application est mise à jour.

Une version reçue ne prévient pas le pilotage : elle n'a rien à renvoyer. Elle prévient l'interface
une fois par passe, si elle a changé le contenu de l'appareil (règle b).

## Conséquences

- Un appareil dont l'horloge avance beaucoup date ses versions dans le futur. Les modifications
  suivantes, sur tous les appareils, se datent alors un millième après ces versions : elles gagnent
  toujours, mais leur date affichée n'est plus l'heure réelle. Le risque accepté par 0075 se réduit
  aux modifications faites sans avoir vu la version la plus récente.
- Un envoi ignoré coûte une lecture de plus, pour ce document seulement.
- Une fiche importée d'un ancien JSON garde ses clés obsolètes (`armorClass`, `meleeAttackBonus`…),
  qu'aucun calcul ne lit.
- Une fiche reçue qu'une version plus ancienne de l'application ne sait pas lire (une valeur
  nouvelle dans une liste fermée) reste sur le serveur. Si cette version la modifie ensuite, sa
  version, plus récente, l'emporte et perd les nouveautés : c'est le contrôle de version écarté par 0075.
- Le moteur reste inerte dans cette étape : l'accord avant le premier envoi le met en marche.
