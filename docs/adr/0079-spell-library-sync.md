# 0079 — Bibliothèque de sorts synchronisée : date facultative, accord par sorte, fin de la relecture

**Statut** : Acceptée

## Contexte

Les sorts devaient suivre les personnages « s'il reste de la marge »
([0075](0075-optional-account-local-first-sync.md), point 6). Sans eux, un personnage reçu sur un
appareil neuf n'y montre aucun de ses sorts. Ni table ni migration Supabase : `documents` accepte
déjà `kind = 'spell'` ([0076](0076-personal-documents-and-group-data.md)). Décidé le 14/12/2026
dans #252.

Faits relevés :

- Un `Spell` n'avait ni date de modification ni suppression logique. Les bibliothèques déjà sur les
  appareils et les fichiers d'import n'ont donc pas de date, et le serveur en exige une.
- L'accord déjà donné avant le premier envoi ne valait pas pour les sorts : la question disait
  qu'ils « restent sur cet appareil ».
- La lecture reprend toujours 5 s avant la dernière écriture du compte. Un personnage relu à chaque
  passe ne se voit pas ; une bibliothèque envoyée d'un coup, si : environ 46 sorts relus à chaque
  passe, sans fin (mesuré sur la base locale, Chromium ralenti 4 fois, 100 ms de latence).
- Dans les mêmes conditions, le premier envoi de 162 sorts prend 18 s, celui de 319 sorts 35 s. Un
  appareil neuf les reçoit en moins de 3 s.

## Décision

1. **`updatedAt` est facultatif dans `Spell`, et un sort sans date vaut une date fixe**,
   `1970-01-01T00:00:00.000Z` (`UNDATED_AT`), calculée à la lecture. Ni migration du stockage, ni
   date inventée : il perd contre toute version datée, et entre deux versions sans date, celle du
   serveur gagne (règle c de 0075). Dater les bibliothèques du jour de la mise à jour aurait fait
   gagner le dernier appareil mis à jour, pas la dernière correction.
2. **Les sorts suivent les mêmes règles que les personnages** (règles a à d de 0075, et
   [0078](0078-character-sync-engine.md)) : suppression logique, date croissante, version reçue
   écrite telle quelle, champs inconnus gardés. Elles vivent dans une classe commune,
   `LocalStorageDocumentRepository`.
3. **Un import de sorts compare le contenu sans les dates** : réimporter le même fichier n'écrit ni
   n'envoie rien. Un sort qui en remplace un autre est daté de l'instant de l'import ; un sort
   nouveau garde sa date, ou son absence de date.
4. **L'accord vaut par sorte de document.** Un accord donné avant les sorts ne couvre que les
   personnages : la question revient une fois, sur chaque appareil déjà connecté qui a des sorts. En
   attendant la réponse, rien n'est envoyé ni reçu sur cet appareil, personnages compris. Refuser
   déconnecte, comme au premier accord. Un appareil sans sorts n'a pas de question et reçoit ceux du
   compte.
5. **Le recouvrement de lecture s'arrête une fois la position stabilisée** : quand une passe
   commencée au moins 5 s après avoir atteint la position a relu le recouvrement sans rien trouver
   de plus récent, la suivante reprend juste après. Cela suppose qu'une écriture met moins de 5 s à
   être validée, ce que le recouvrement supposait déjà.
6. **Les documents partent toujours un par un.** Le premier envoi d'une grosse bibliothèque dure
   quelques dizaines de secondes, en arrière-plan, une seule fois, et reprend où il en était après
   une interruption. Envoyer plusieurs documents de front irait environ cinq fois plus vite ; à
   reconsidérer si un joueur s'en plaint.

Écarté :

- **Laisser les sorts se synchroniser sans redemander**, ou les laisser en pause pendant que les
  personnages continuent. Le premier contredit ce que la question promettait ; le second ajoute un
  état partiel à expliquer, pour une question posée une seule fois.

## Conséquences

- Les sorts importés par un joueur sont copiés dans son compte, lisibles par lui seul. Ils ne vont
  toujours pas dans le dépôt (règle 11 de [`docs/architecture.md`](../architecture.md)).
- Deux appareils qui avaient chacun leur version sans date d'un même sort gardent celle du premier
  envoyé. Mieux vaut commencer par l'appareil dont la bibliothèque fait référence.
- Supprimer un sort le retire de tous les appareils du compte. Un personnage qui le connaissait ne
  l'affiche plus, comme avant sur un seul appareil.
- Une nouvelle sorte de document redemandera l'accord sur les appareils qui en ont déjà.
- L'historique de jeu reste propre à chaque appareil.
