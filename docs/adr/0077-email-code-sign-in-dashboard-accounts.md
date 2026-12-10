# 0077 — Connexion par code et lien envoyés par e-mail, comptes créés depuis le tableau de bord

**Statut** : Acceptée

## Contexte

L'[ADR 0075](0075-optional-account-local-first-sync.md) (règle 5) choisit Supabase Auth, avec une
frontière `src/lib/auth/` et des inscriptions fermées jusqu'aux groupes. Il laisse les méthodes de
connexion « à l'implémentation ». Décidé le 10/12/2026 dans #225, mis en œuvre dans #234.

workout-manager s'est d'abord connecté par lien magique ([son ADR 0013][wm-0013]), puis a ajouté
un mot de passe parce que le lien était pénible pour se reconnecter ([0018][wm-0018]). Ici,
l'application s'installe sur l'écran d'accueil ([0045](0045-offline-service-worker.md)). Or un
lien reçu par e-mail s'ouvre dans le navigateur par défaut du téléphone, pas dans l'application
installée : la session s'ouvrirait ailleurs.

Faits vérifiés sur la base locale le 10/12/2026 (CLI 3.5.0) :

- avec `shouldCreateUser: false`, une adresse sans compte reçoit 422 `otp_disabled`. Une adresse
  mal formée reçoit la même réponse : Supabase ne valide pas le format ;
- un code faux, expiré ou déjà utilisé, comme une adresse sans compte, reçoit 403 `otp_expired` ;
- le modèle d'e-mail par défaut ne porte qu'un lien, sans le code ;
- inscriptions fermées : une invitation part bien, mais tant que la personne invitée n'a pas ouvert
  son lien, une demande de code lui est refusée (`signup_disabled`). Ce lien ramène sur l'accueil
  (la Site URL), où la session n'est pas reprise.

## Décision

Précise la règle 5 de 0075.

1. **Un e-mail porte un code à 6 chiffres et un lien.** Le code se saisit dans l'application et se
   vérifie par `verifyOtp` ; il marche dans l'application installée et sur un autre appareil. Le
   lien ouvre la session dans le navigateur où il s'ouvre. Ni mot de passe ni Google pour le
   19/12. Aucun secret à retenir, et le code se colle (`autocomplete="one-time-code"`) : pas de
   test cognitif (WCAG 3.3.8).
2. **Mode `implicit` de supabase-js**, écrit explicitement même s'il est le défaut : un lien
   s'ouvre dans un autre navigateur que celui de la demande, ce que le mode PKCE interdirait.
3. **L'application ne crée jamais de compte** (`shouldCreateUser: false`). La frontière traite la
   réponse « pas de compte » comme un envoi réussi, et l'écran dit la même chose dans les deux cas :
   « Si un compte existe pour cette adresse, un e-mail vient de partir ». L'API, elle, révèle la
   différence : ce message sert l'interface, il ne protège pas les adresses. Comme Supabase ne
   valide pas le format d'une adresse, l'application le contrôle avant l'envoi.
4. **Les comptes se créent depuis le tableau de bord** du projet hébergé, dont les inscriptions sont
   fermées. On crée l'utilisateur déjà confirmé (Authentication › Users › Add user), plutôt que par
   une invitation : sans ouvrir son lien, un invité ne peut pas demander de code.
5. **Sans projet Supabase dans le build, le compte n'existe pas** : `/account` répond 404 et
   l'accueil n'y mène pas. C'est le cas des aperçus Vercel. Les variables `NEXT_PUBLIC_` sont
   figées au build ; une seule des deux, ou une URL invalide, fait échouer le build.
6. **La page `/account`** demande l'adresse, puis le code. Une fois connecté, elle montre
   l'adresse et « Se déconnecter », qui ne ferme que la session de cet appareil. Le lien de l'e-mail
   ramène sur cette page.
7. **Modèle d'e-mail versionné** dans `supabase/templates/`, en français. Il sert à la base locale
   (`config.toml`) et se recopie à la main dans le tableau de bord du projet hébergé, avec une
   longueur de code réglée à 6.

## Conséquences

- La reconnexion demande d'ouvrir sa messagerie à chaque fois, comme pour workout-manager avant son
  mot de passe. Un mot de passe ou Google restent possibles après le 19/12, sans toucher au reste :
  seuls la frontière et l'écran de connexion bougent.
- Délai d'une minute entre deux codes pour une même adresse, comme le projet hébergé avec son
  expéditeur. Seul le dernier code reçu fonctionne. L'écran annonce le délai restant.
- Les tests e2e créent leurs comptes par l'API d'administration de la base locale. Ils lisent l'e-mail
  dans Mailpit, le serveur SMTP local de la CLI, qui doit tourner aussi en CI.
- Une invitation ne connecte pas encore : la session n'est pas reprise sur l'accueil, et l'invité
  doit ouvrir son lien avant de pouvoir demander un code. À traiter avec les invitations de groupe.
- La suppression du compte n'est pas proposée dans l'application : elle demanderait une fonction
  SQL (#232, en Backlog). En attendant, un compte se supprime depuis le tableau de bord.
- La frontière lit dans l'adresse le résultat d'un lien avant que le client ne la traite et ne
  l'efface. Tout autre usage du client (la synchronisation) vient donc après le premier appel de
  `getAuthService`.

[wm-0013]: https://github.com/TwelveLab12/workout-manager/blob/main/docs/adr/0013-compte-lien-magique.md
[wm-0018]: https://github.com/TwelveLab12/workout-manager/blob/main/docs/adr/0018-connexion-par-mot-de-passe.md
