# Assistant du blog : le Worker

Reçoit les questions du chat d'angelo-lima.fr et répond à partir des articles publiés, avec Workers AI.
Conception et décisions : [`docs/specs/assistant.md`](../docs/specs/assistant.md).

Tout tient dans le plan gratuit de Cloudflare. Aucune clé d'API, un seul secret : celui de Turnstile (anti-robot).

## Trajet d'une question

```
 navigateur : cherche dans l'index, envoie la question, les slugs trouvés et celui de l'article affiché
     |
     v
 origine -> secret, taille, format -> rafale -> Turnstile -> catalogue + articles -> compteurs -> modèle
     |           |                      |          |              |                    |           |
    403       503/400/413              429        403            503                  429       429/502
```

La réponse arrive en NDJSON : `{"s": source}` avant sa première citation, `{"d": texte}`, puis `{"done": true}` ou `{"error": code}`.
À chaque refus, le navigateur affiche les articles trouvés par sa propre recherche.

Forme du flux de Gemma 4, relevée le 28/12/2026 sur deux réponses (extraits : `test/gemma-stop.txt`, `test/gemma-length.txt`) :

1. des morceaux `choices[0].delta.content` ;
2. un morceau sans texte, avec `finish_reason` à `stop` (réponse finie) ou `length` (plafond de tokens atteint) ;
3. un morceau sans `choices`, puis `{"response":"","usage":…}` avec la consommation totale ;
4. `data: [DONE]`, toujours en dernier.

`length`, ou un flux fermé sans `[DONE]`, donne `{"error":"model"}` : une réponse coupée n'est jamais annoncée comme complète.

| Fichier | Rôle |
|---|---|
| `src/handler.js` | l'ordre des étapes ci-dessus |
| `src/input.js` | tailles maximales et format de la requête |
| `src/visitor.js` | origines, Turnstile, empreinte du visiteur |
| `src/site.js` | lecture du catalogue et des articles sur angelo-lima.fr |
| `src/quota.js` | compteurs du jour (Durable Object SQLite) |
| `src/prompt.js` | consigne au modèle, contexte borné, coût en neurones |
| `src/answer.js` | lecture du flux, contrôle des citations |
| `../src/lib/assistant/search.mjs` | découpage et recherche, partagés avec le site |
| `../src/lib/assistant/about.mjs` | présentation d'Angelo, la seule que le modèle reçoit |

Employeurs et clients : ne jamais les écrire dans ce dépôt, et ne jamais envoyer au modèle la page À propos ou le CV.
La consigne seule n'a pas suffi pendant les essais.

## Développement

```bash
# à la racine du dépôt
npm run build:essai      # site avec la clé Turnstile de test, dans .astro/essai
npm run preview:essai    # http://localhost:4321

# dans worker/
npm ci
npm run dev              # http://localhost:8787, modèle simulé
npm test
npm run check            # wrangler deploy --dry-run
```

`npm run dev` à la racine affiche aussi le chat. Dans une question, `[quota]`, `[panne]`, `[vide]` ou `[coupure]`
déclenche le cas correspondant. Aucun appel à Workers AI : `wrangler.dev.jsonc` ne déclare pas de binding `ai`,
parce que wrangler l'enverrait au vrai service même en local.

Deux contrôles se lancent à la main : `node test/concurrency.mjs` (flux et 25 requêtes simultanées sur le vrai workerd)
et `node test/cpu.mjs` (temps CPU, Linux seulement ; avec le chemin d'une autre copie du dépôt, il compare les deux).

## Mise en service

Faite le 28/12/2026 : le chat est en ligne. Ces étapes servent à repartir de zéro (autre compte Cloudflare, autre domaine).
L'ordre compte : le Worker lit un catalogue que le site doit déjà publier.

1. **Publier le site sans le chat** : vider `ASSISTANT.turnstileSiteKey` (`src/site.ts`), puis fusionner. Le bouton et les
   champs disparaissent, le catalogue reste publié. Vérifier que
   <https://angelo-lima.fr/assets/assistant/catalogue-fr.json> répond.
2. **Créer le widget Turnstile** dans le tableau de bord Cloudflare, mode *Managed*, domaines `angelo-lima.fr` et
   `www.angelo-lima.fr`. Noter la clé de site (publique) et la clé secrète.
3. **Déployer le Worker**, dans `worker/` :
   ```bash
   npm ci
   npx wrangler login
   npm run deploy
   npx wrangler secret put TURNSTILE_SECRET   # coller la clé secrète
   ```
   Entre les deux dernières commandes, le Worker refuse tout. L'adresse affichée doit être celle de
   `ASSISTANT.url` dans `src/site.ts`.
4. **Lancer le banc avec le vrai modèle** (section suivante) et lire les réponses, d'abord les deux questions sur les
   employeurs. C'est aussi le premier passage du Worker entier sur le vrai modèle. Une réponse coupée y est signalée avec
   sa cause : voir « Forme du flux ».
5. **Ouvrir** : mettre la clé de site dans `ASSISTANT.turnstileSiteKey` (`src/site.ts`), puis fusionner.
6. **Vérifier en ligne**, en FR et en EN. Dans les métriques du Worker, regarder le temps CPU et les erreurs
   « Exceeded CPU Limits » : voir « Limites connues ».

## Déployer une mise à jour

Quand une modification touche le Worker et le site, **le Worker d'abord** : fusionner publie le site tout de suite.

1. Sur la branche, dans `worker/` : `npm test`, le banc avec le vrai modèle si la consigne a changé, puis `npm run deploy`.
2. Fusionner : le site se déploie.

Pour le champ `reading` (article affiché), aucun ordre ne casse le chat : le nouveau Worker accepte une requête sans ce champ,
l'ancien l'ignore. Mais tant que l'ancien Worker est en place, le site n'y gagne rien. Exception : après un changement de
`chunk()` (`search.mjs`), les numéros de sections diffèrent d'un côté à l'autre, il faut enchaîner les deux sans attendre.

## Banc d'essai

```bash
npm run build                                  # à la racine
npm run eval --prefix worker                   # modèle simulé : vérifie la recherche et la chaîne, pas les réponses
npm run eval --prefix worker -- --cat article  # une seule catégorie ; le `--` seul est obligatoire
```

La catégorie `article` pose ses questions depuis l'encadré de fin d'article. Les autres sont dans `eval/questions.mjs`, et une
catégorie inconnue en affiche la liste. Le détail d'une catégorie va dans son propre fichier, sans effacer celui du dernier passage complet.

Avec `CLOUDFLARE_ACCOUNT_ID` et `CLOUDFLARE_API_TOKEN` (modèle de jeton « Workers AI » du tableau de bord, droits *Read* et *Edit*) dans l'environnement, il appelle le
vrai modèle. Il s'arrête à 5 000 neurones par lancement (`NEURON_CAP` pour changer). Le prototype en consommait environ 130 par
question, soit autour de 4 400 pour les 34 et de 1 000 pour les 8 de la catégorie `article`. Ce quota est partagé avec le chat en ligne :
deux passages complets en 24 heures l'épuisent presque.

Les contrôles automatiques signalent une source manquante, un refus trop long ou un vouvoiement et, depuis un article affiché,
toute source autre que celle attendue. Ils signalent aussi le refus sur les employeurs quand il n'est pas attendu, ou son
absence quand il l'est. La lecture tranche.
À relancer après tout changement de consigne, de modèle ou de recherche.

Constaté le 29/12/2026 avec le vrai modèle : « Qui est Angelo ? » donnait une présentation sans article affiché, mais le refus sur les employeurs depuis un article (3 fois sur 3 chacun), d'où la phrase qui en parle dans `readingNote` (`src/prompt.js`).

## Plafonds

| Quoi | Valeur | Où |
|---|---|---|
| Questions par visiteur et par jour | 15 | `QUESTIONS_PER_VISITOR_PER_DAY`, `wrangler.jsonc` |
| Questions par jour, tout le site | 60 | `QUESTIONS_PER_DAY`, `wrangler.jsonc` |
| Rafale | 5 par minute et par visiteur, très approximatif | `ratelimits`, `wrangler.jsonc` |
| Entrée et sortie du modèle | 16 700 et 500 tokens | `src/prompt.js` |
| Question, historique, articles, corps | 400 caractères, 6 messages, 8 articles, 24 Ko | `src/input.js` |

Les compteurs repartent à minuit UTC. Une question est comptée avant l'appel au modèle et n'est jamais rendue, même si le
modèle échoue.

Le quota gratuit de Workers AI, lui, semble se libérer sur 24 heures glissantes (constaté les 28 et 29/12/2026), pas à
minuit UTC comme le dit la documentation de Cloudflare.

Après un changement dans `wrangler.jsonc` : `npm run deploy`.

### Coût estimé

60 questions au pire cas coûtent 9 927 neurones **estimés**, sous les 10 000 gratuits. Un test échoue si une modification
fait dépasser cette estimation.

Le Worker n'a pas le découpage en tokens du modèle, il le déduit de la longueur : 3,2 caractères par token pour le site
(le plus bas mesuré sur le banc), 2 octets par token pour le texte du visiteur. Des caractères rares peuvent coûter
davantage. Un visiteur qui les choisit exprès peut donc faire tomber le quota gratuit avant la 60e question.

Dans ce cas, Workers AI refuse l'appel et le chat bascule sur la recherche, le temps que des neurones se libèrent (voir
« Plafonds »). Sur le plan Free, rien n'est facturé. Sur un plan payant, le dépassement le serait.

## Couper le chat

- **Le retirer du site** : vider `turnstileSiteKey` dans `src/site.ts` et fusionner. Effectif après le déploiement du site.
- **Arrêter les réponses tout de suite** : `QUESTIONS_PER_DAY` à `"0"`, puis `npm run deploy`. Le bouton reste, et le
  chat propose les articles trouvés par la recherche.
- **Tout couper** : `npx wrangler delete`. Le chat bascule de la même façon sur la recherche.

## Changer de modèle

1. `MODEL` dans `wrangler.jsonc`.
2. `NEURONS` dans `src/prompt.js` : son tarif par million de tokens, en entrée et en sortie. Lancer `npm test` : si le
   test du coût estimé échoue, baisser `MAX_INPUT_TOKENS` ou `QUESTIONS_PER_DAY`.
3. `modelInput` dans le même fichier : `chat_template_kwargs` coupe le raisonnement de Gemma 4, à adapter.
4. Relancer le banc avec le vrai modèle, puis `npm run deploy`.

## Vie privée

- L'adresse IP n'est jamais écrite. Le compteur porte une empreinte : HMAC de l'adresse et du jour avec le secret du
  Worker, puis hachage avec un sel aléatoire du jour. Sel et empreintes sont effacés à minuit UTC.
- Cloudflare peut restaurer un Durable Object SQLite à un état passé pendant 30 jours. D'anciennes empreintes peuvent
  donc y subsister, avec leur sel. Sans le secret du Worker, elles ne permettent pas de retrouver une adresse.
- Ni question ni réponse n'est stockée ou journalisée par ce code, et les journaux du Worker sont désactivés.
  La conversation vit dans l'onglet du visiteur (`sessionStorage`).

## Limites connues

- **CPU** : le plan gratuit accorde 10 ms par requête. Mesuré chez Cloudflare le 29/12/2026, sur 14 questions et **avant** la
  lecture groupée : médiane 30 ms, p99 70 ms, aucune coupée. La documentation tolère des dépassements peu fréquents, sans
  chiffre, et annonce des coupures s'ils deviennent réguliers. Le chat basculerait alors sur la recherche.
  - **Ce que la lecture groupée change**, en local (Celeron N5105, 225 tokens, fil principal de workerd, part incompressible
    du réseau déduite) : le flux passe de 176 à 28 ms à 100 tokens par seconde, de 173 à 49 ms à 40 par seconde. Le gain vient
    des réveils du Worker et de son réseau, presque pas du JavaScript : lui seul ne passe que de 2,3 à 1,5 ms, et un profil
    dans l'isolat, aveugle à une partie des réveils, donne 8,7 ms avant comme après. **Si Cloudflare ne facture pas ces
    réveils, le gain en ligne sera presque nul. À relire dans les métriques après le déploiement.**
  - **Si les métriques ne bougent pas**, vérifier d'abord que le flux de Workers AI est bien natif en production. Il l'est dans
    le code de workerd, ce n'est pas vérifié en ligne. Sinon `modelReader` lit token par token, sans rien signaler.
  - **Ce qui reste** : avant l'appel au modèle, au moins 5 ms de JavaScript et d'appels à la plateforme sur la même machine,
    20 ms à la première question d'une instance (bornes basses, au profileur). Rien n'y domine : le découpage des articles
    prend 0,3 ms (1 ms la première fois), le précalculer au build ne changerait donc presque rien. À froid, les 10 ms restent
    probablement dépassées.
  - **Prochain levier** si des requêtes sont coupées : `GROUP_MS` et `GROUP_MAX` dans `src/answer.js` (moins de réveils, texte
    plus saccadé), puis le plan payant.
- **Texte retenu par la lecture groupée** : `readAtLeast` n'a pas de délai maximal. Si le modèle marque une pause, jusqu'à une
  dizaine de tokens attendent la suite. Si la connexion se perd, ils ne s'affichent pas ; la coupure est signalée comme avant.
- **100 000 requêtes par jour** pour tout le compte Workers. Un script peut les épuiser sans passer Turnstile : le chat
  bascule alors sur la recherche, et les autres Workers du compte s'arrêtent aussi jusqu'à minuit UTC.
- Des visiteurs derrière la même adresse (entreprise, école) partagent les 15 questions.
- Un nouvel article met jusqu'à 20 minutes à être connu de l'assistant (caches de GitHub Pages et du Worker).
- **Rafale** : le plan gratuit accepte la limite, mais elle est très approximative. Mesuré en ligne : 2 refus sur
  45 requêtes en 45 secondes, pour 5 par minute. Le plafond quotidien du Durable Object est la seule limite exacte.
