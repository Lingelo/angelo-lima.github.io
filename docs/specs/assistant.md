# Assistant de chat du blog : conception

Date : 28/12/2026. Risque : critique (point d'accès public). État : en service depuis le 28/12/2026.
Mise en service et exploitation : [`worker/README.md`](../../worker/README.md).

## But

Un visiteur pose une question, en français ou en anglais. L'assistant répond à partir des seuls articles
publiés et donne des liens vers ses sources. Coût : zéro. Aucun service payant.

Hors périmètre : mémoire entre deux visites, statistiques d'usage, recherche sémantique, autres langues.

## Architecture

```
 Navigateur                              Worker (Cloudflare)              Ailleurs
 ----------                              -------------------              --------
 bouton, champ (HTML de la page)
   | action : charge le panneau et Turnstile
   | 1re question : charge l'index
 recherche BM25 locale
   | question, langue, historique court,
   | slugs + numéros de sections, jeton,
   | slug de l'article affiché (facultatif)
   +------------------------------------> 1 origine, taille, format
                                          2 rafale par visiteur
                                          3 jeton anti-robot ------------> Turnstile
                                          4 slugs contre le catalogue ---> angelo-lima.fr
                                            textes /<lang>/<slug>.md ----> angelo-lima.fr
                                          5 compteurs du jour -----------> Durable Object
                                          6 consigne, appel -------------> Workers AI (Gemma 4)
 texte au fil de l'eau  <---------------- 7 citations validées
```

## Décisions

| Sujet | Choix | Pourquoi | Prix à payer |
|---|---|---|---|
| Recherche | BM25 dans le navigateur, index produit au build | 10 ms de CPU par requête sur le plan Free | un index à télécharger à la première question |
| Ce que le client envoie | slugs et numéros de sections (entiers) | il ne peut pas fournir de texte présenté comme un article | le Worker relit les articles lui-même |
| Numéros de sections | en plus des slugs | les sections trouvées ont toujours leur place ; jusqu'à 3 articles entiers remplissent le reste, du plus au moins pertinent | le découpage est un module partagé ; le troisième article est souvent coupé |
| Catalogue | JSON publié par le site, gardé 5 min | une publication est prise en compte sans redéployer | jusqu'à 20 min de retard avec le cache de GitHub Pages |
| Compteurs | un seul Durable Object, SQLite | incrément atomique, visiteur et total ensemble | une seule région, quelques dizaines de ms |
| Cache des articles | mémoire du Worker | la Cache API n'est pas annoncée comme active sur workers.dev | vide à chaque nouvelle instance |
| Jeton anti-robot | un par question | pas de session à gérer ni à protéger | un appel de vérification par question |
| Citations | filtrées dans le flux, côté Worker | un numéro inconnu n'atteint jamais la page | un `[` attend son `]` avant d'être affiché |
| Lecture du modèle | par groupes d'environ 100 ms avec `readAtLeast`, propre à Cloudflare ; le premier texte part seul | un réveil du Worker par token coûtait plus de CPU que tout le reste (mesure locale) | jusqu'à une dizaine de tokens attendent si le modèle marque une pause, et manquent si la connexion se perd (la coupure est signalée) |
| Question posée en fin d'article | l'article affiché part en tête, avec ses 3 meilleures sections (ou aucune), puis 2 autres articles | « combien ça coûte ? » ne contient aucun mot de l'article : la recherche seule l'oublie | moins de place pour les autres articles |
| Article affiché annoncé au modèle | le navigateur envoie son slug (`reading`) ; la consigne le nomme juste avant la question, numéro et titre tirés du catalogue | envoyé en tête sans être annoncé, le modèle répondait « question trop vague » ou parlait d'un autre sujet | environ 400 tokens de moins pour les articles ; une question sur autre chose dépend du jugement du modèle |

## Champs dans la page

`src/components/AskField.astro` : dans le hero de l'accueil, avec des suggestions tirées de la liste du panneau
(`HOME_IDEAS`, `src/scripts/assistant/texts.ts`), et à la fin de chaque article.

- **Envoi** : le panneau s'ouvre et pose la question, à la suite de la conversation s'il y en a une. Champ vide : il s'ouvre, prêt à écrire,
  sauf pendant une réponse (second appui d'un double appui) : il ne prend pas le focus. Panneau lent à charger : « Demander » affiche « … »
  et un message est annoncé.
- **Écran peu haut** (accueil) : le repère « Articles » garde sa place sous le champ. Sous 800 px, une seule suggestion sur mobile et aucune
  sur ordinateur ; sous 740 px, aucune. Sinon la liste d'articles descendrait.
- **Une réponse à la fois** : les questions suivantes attendent leur tour, visibles dans le panneau (`src/scripts/assistant/thread.ts`).
  La file ne survit pas à un changement de page.
- **Article favorisé** : pour la question envoyée depuis l'encadré et ses suites, jusqu'à « Nouvelle conversation » ou un changement
  de page. Un envoi vide ouvre seulement le panneau, sans favoriser l'article. `reading` suit la même règle.
- **`reading` ignoré sans erreur** : absent, mal formé, hors du catalogue de la langue, ou article dont le texte n'a pas pu être lu
  (le modèle dirait à tort n'y avoir rien trouvé). La question reçoit alors la même réponse qu'avant ce champ.
- **Bouton flottant** : masqué tant que le champ est à l'écran.
- **Sans JavaScript** : ni champ ni bouton ; l'accueil retrouve ses deux liens.

## Invariants

1. Aucun texte venu du client n'est présenté au modèle comme un article : `<` et `>` y sont remplacés, les retours à la ligne aussi.
   L'article affiché n'est désigné que par son slug : son titre et son numéro viennent du catalogue.
2. Le compteur est incrémenté avant l'appel au modèle, dans un bloc sans `await`. Il n'est jamais rendu en cas d'échec.
3. Un secret Turnstile absent, ou une clé de test en production, refuse toutes les requêtes.
4. Le coût estimé de 60 questions au pire cas reste sous 10 000 neurones : entrée et sortie sont bornées, un test le vérifie.
   C'est une estimation, pas une garantie : un visiteur qui choisit des caractères coûteux en tokens peut épuiser le quota
   gratuit avant la 60e question. Le chat bascule alors sur la recherche, sans facturation sur le plan Free. Voir « Coût estimé » dans [`worker/README.md`](../../worker/README.md#coût-estimé).
5. Le contenu de la page À propos et du CV n'est jamais envoyé au modèle. Il reçoit une courte présentation publique, sans employeur ni client.
6. Questions, réponses et adresses IP ne sont ni stockées ni journalisées.
7. Clé de site vide : le HTML du site est identique, octet pour octet, à celui d'un site sans assistant.

## Pannes

Quota épuisé, Worker injoignable, réponse vide ou coupée, vérification refusée : le panneau montre les
articles trouvés par la recherche locale, avec une phrase qui dit ce qui se passe. Sans résultat, il le dit
et renvoie aux archives.

## Étapes de construction

1. Modules partagés (découpage, BM25), comparés au classement du prototype.
2. Index et catalogue produits au build.
3. Worker et ses tests.
4. Bouton et panneau.
5. Banc d'essai, CI, documentation.
6. Preuves : navigateur, CPU, concurrence, comparaison de `dist/`.
