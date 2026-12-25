# SyncKai 2.6.0 : synthèse de l'audit du 2026-12-25

Base auditée : `develop` = `330b1b1`, avant la 2.6.0. Dernière version publiée : 2.5.0. Lecture seule : aucun fichier du projet modifié. Détail de chaque constat : `findings.md`. Méthode et limites : `README.md`.

**En bref.**

1. **Rien de critique, rien d'élevé.** 90 constats confirmés ou plausibles après dédoublonnage (13 moyens, 77 faibles), 1 réfuté.
2. **Ne pas publier en l'état** : 7 problèmes moyens viennent de nouveautés de la 2.6.0, dont 5 dans l'import Netflix, et les textes des stores sont incomplets. Les corrections proposées sont petites, sauf une moyenne (IMP-02).
3. Proposition : **14 corrections avant la 2.6.0**, le reste en 2.7 ou plus tard.
4. Quatre points dépendent de toi (partie 3).

---

## 1. À corriger avant la 2.6.0

« Rejoué » = refait par la session principale après l'audit, sur l'extension construite avec de faux AniList / MyAnimeList, ou sur les vraies fonctions du code.

### 1.1 Nouveautés de la 2.6.0

| Constat | Ce que voit l'utilisateur | Correction | Contrôle |
|---|---|---|---|
| **SYNC-01** · séries en sommeil | « Pause » ou « Tout mettre en pause » avec les deux comptes : si MyAnimeList échoue une seule fois, AniList passe en pause, MyAnimeList reste « en cours », et le message annonce une réussite. Aucun « Réessayer ». | Se souvenir du service déjà écrit et ne reprendre que l'autre | Rejoué dans Chromium |
| **LIFE-02** · import Netflix sur Firefox | L'import s'arrête en erreur après 28 titres quand AniList est limité à 30 requêtes par minute (relevé le 2026-12-08) : Firefox coupe SyncKai au bout de 30 s d'attente silencieuse, et l'attente du quota AniList dure 60 s. | Un appel léger toutes les 20 s pendant l'attente | Rejoué dans Firefox 162 : échec à 28 sur 40. Avec l'appel : 40 sur 40 |
| **TRK-01** · import en cours | Un épisode terminé pendant un import est refusé par AniList et enregistré environ une minute plus tard : l'import ne laisse que 2 requêtes par minute, une synchro en demande 3. | Garder 6 requêtes au lieu de 2 | Rejoué dans Chromium |
| **IMP-01** · import depuis le fichier | Une série que Netflix renvoie sous un autre identifiant n'est ni importée ni signalée. | Accepter cette réponse pour l'import depuis le fichier (la lecture de la page garde son contrôle) | Rejoué sur la règle du code |
| **IMP-02** · lecture Netflix | Une coupure réseau d'environ 10 s fait disparaître des séries sans un mot. Si toutes les lectures échouent : « Aucun épisode d'anime terminé ». | Redemander après 5 s puis 15 s, sinon une vraie erreur (textes existants) | Test des auditeurs, pas rejoué |
| **IMP-03** · import depuis le fichier | Un film avec « : » dans son titre (*Demon Slayer: Infinity Castle*) est perdu s'il a deux lignes, ou si sa série a aussi été vue. | Garder le titre entier dans ces cas | Rejoué sur les fonctions du code |
| **IMP-04** · temps restant | « < 1 min » affiché alors qu'il reste 7 min : l'estimation se base sur le départ rapide. | Ne rien afficher la première minute, puis le rythme des 60 dernières secondes | Rejoué sur un rythme modélisé |

**À savoir pour TRK-01 :** l'import ralentit un peu, environ 8,7 min pour 208 titres au lieu de 7,4 (10,4 avant l'accélération).

### 1.2 Problèmes déjà dans la 2.5.0, moyens et faciles à corriger

| Constat | Ce que voit l'utilisateur | Correction |
|---|---|---|
| **TRK-02** · panne d'AniList | Pendant une panne annoncée par AniList (réponse 403), l'épisode terminé n'est pas mis en attente : il est perdu si on ne clique pas « Réessayer ». | Traiter cette réponse comme une coupure réseau |
| **POP-02** · Agenda du panneau | L'épisode qu'on vient de finir n'est pas marqué « Vu » tant qu'on n'ouvre pas le popup. | Relire la liste si elle n'est plus à jour |
| **PNL-02** · alerte de sortie | Un clic sur la notification ouvre l'onglet, mais le navigateur reste derrière (prévu par la documentation de Chrome, pas observé sur un vrai bureau). | Ramener la fenêtre devant (à vérifier par toi sur Windows) |

Les deux lecteurs avaient proposé la 2.7 pour ces trois-là, parce qu'ils existent déjà. Je les remonte pour appliquer notre règle : moyen, petit et sans risque = 2.6.0. IMP-02 est remonté aussi, malgré une correction un peu plus longue : c'est la nouveauté principale de la version.

### 1.3 Textes et tests

| Constat | Quoi |
|---|---|
| **SEC-01** | Les textes des stores ne parlent ni de l'import depuis le fichier, ni de l'onglet Netflix rouvert, ni de l'alarme des séries en sommeil |
| **SEC-02** | `PRIVACY.md` : date encore au 2026-11-11, onglet rouvert absent (anglais, français, allemand) |
| **ARCH-04** | Un test échoue toute la journée du **1er janvier** et bloquerait une publication ce jour-là |
| **ARCH-05** | Le README pointe vers 4 images supprimées : la page GitHub les montre cassées, et la 2.6.0 copierait ce README sur `main` |

---

## 2. Pour la 2.7

45 constats, tous faibles. Les plus utiles :

- **Suggestions** (PNL-01) : *Attack on Titan* saison 1 n'est jamais proposé, à cause d'un OVA plus récent qu'AniList classe « avant ».
- **+1 à la main** (POP-01) : en rouvrant le popup dans les 90 s, l'ancien numéro s'affiche encore.
- **Agenda** (POP-04) : « Pas encore de série en cours » alors que la lecture a échoué.
- **Séries en sommeil** (TRK-03, TRK-04, POP-03) : pas de nouvel essai après une erreur serveur, conflit avec un import en cours, message perdu si la session se ferme.
- **Clavier et lecteurs d'écran** (UI-01 à UI-06) : le focus se perd après certaines actions.
- **Panneau sans compte** (UI-07) : il renvoie vers le popup au lieu de proposer « Connecter ».
- **Outillage** (ARCH-01, ARCH-02) : une CI rouge peut passer inaperçue.

24 autres constats sont notés « plus tard » et 5 abandonnés (le gain ne vaut pas le code).

---

## 3. Ce qui dépend de toi

1. **Disney+ (CNT-01, plausible, non prouvé).** L'épisode suivant pourrait être envoyé comme vu dès son démarrage. Prouvé avec une fausse barre de lecture, jamais observé sur le vrai site. À vérifier avec la version de développement : cliquer « Épisode suivant » pendant le générique, puis regarder si l'épisode suivant est synchronisé aussitôt. Si oui, la correction (environ 3 lignes, déjà essayée) entre dans la 2.6.0.
2. **Import de séries abandonnées ou en pause (IMP-06).** Aujourd'hui, l'import les remet « en cours » si la plateforme est en avance, case cochée d'avance, sans le dire. Je propose de les laisser décochées et d'afficher leur statut. Si tu dis oui, en 2.6.0 ou en 2.7.
3. **Protection de `main` sur GitHub.** Vérifié ce jour : `main` n'a plus aucune règle, la protection a suivi la branche par défaut sur `develop`. À remettre dans *Settings › Rules* : ajouter `main` aux branches ciblées.
4. **Onglet Confidentialité du Chrome Web Store.** Les blocs `storage` et `alarms` ont changé : à recoller avant le tag, une fois SEC-01 corrigé.

---

## 4. Ce qui va bien

Mesures sur l'extension construite, 2.5.0 publiée contre `develop`, services simulés :

| Mesure | Résultat |
|---|---|
| Taille du paquet Chrome | 3,34 → 3,39 Mo (+1,4 %) |
| Ouverture du popup, 60 séries | 441 → 451 ms sans cache, environ 110 à 150 ms avec cache dans les deux versions |
| Mise à jour d'un profil 2.5.0 rempli | 23 données identiques, synchro en attente gardée, alarmes présentes |
| 40 épisodes à la suite sur une fausse page Crunchyroll | pas de fuite de mémoire |
| Tests sur la vraie extension (`test:ext`) | 44 sur 44 |
| `npm run verify` et `npm run test:e2e` sur `330b1b1` | Réussis : 4679 tests unitaires, 145 tests de bout en bout, 0 erreur ESLint (16 avertissements connus) |

Presque tous les constats de l'audit du 2026-11-10 sont corrigés. Restent ouverts ou partiels : SVOD-02, SVOD-03, ARCH-02, ARCH-04, PNL-02, XB-02, POP-06, UI-01 / ORD-02, UI-04 et UI-05 (numéros de l'ancien audit).

## 5. Ce qui n'a pas été vérifié

- Aucun vrai site de streaming, aucun vrai compte AniList ou MyAnimeList.
- Firefox : connexion et synchro non testées. Brave et Edge : pas testés.
- Les constats ajoutés par les seconds lecteurs (fin de chaque partie de `findings.md`) n'ont pas été recontrôlés.

## 6. Suite proposée

1. Tu choisis les corrections.
2. Je les fais une par une, chacune avec un test qui échoue avant et passe après.
3. `verify` et e2e complets.
4. Tes tests : import Netflix entier (page puis fichier) sur Chrome et sur Firefox, un épisode terminé pendant l'import, onglet Netflix fermé en cours de lecture, bouton ✕, clic sur une alerte de sortie, Disney+.
5. « Go 2.6.0 ».
