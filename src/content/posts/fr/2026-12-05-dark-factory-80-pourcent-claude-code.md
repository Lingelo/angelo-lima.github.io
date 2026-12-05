---
title: "Dark factory à 80 % : Claude Code + Hermes Agent sur un NAS"
subtitle: "Une nuit de décembre, un agent installé sur mon NAS a fusionné et déployé cinq merge requests sans moi. Ce qu'il faudrait pour aller au bout, et pourquoi je ne suis pas sûr de le vouloir."
description: "Hermes Agent pilote Claude Code la nuit sur mon NAS : 17 merge requests en 2 jours sans lire le code. Ce qui manque pour une vraie dark factory."
date: 2026-12-05T01:00:00.000Z
lang: fr
translationKey: "dark-factory-80-percent"
slug: "dark-factory-80-pourcent-claude-code"
thumbnail: "/assets/img/dark-factory-80-claude-code.webp"
shareImg: "/assets/img/dark-factory-80-claude-code.webp"
tags:
  - "IA"
  - "Développement"
  - "Claude Code"
author: "Angelo Lima"
aliases:
  - "/2026-12-05-dark-factory-80-pourcent-claude-code/"
related:
  - "kaizen-ai-sdlc-claude-code"
  - "ai-development-philosophies"
  - "ai-replacing-developers-analysis"
  - "forward-deployed-engineer-fde"
faq:
  - q: "Qu'est-ce qu'une dark factory en développement logiciel ?"
    a: "Une dark factory logicielle est une chaîne où des agents d'IA transforment des spécifications en logiciel sans qu'aucun humain n'écrive ni ne relise le code. Le terme vient de l'industrie (lights-out manufacturing) et a été appliqué au logiciel par Dan Shapiro en janvier 2026, comme dernier niveau de son échelle d'automatisation."
  - q: "Quels sont les niveaux d'automatisation de Dan Shapiro ?"
    a: "Dan Shapiro décrit, dans un billet du 23 janvier 2026, une échelle du niveau 0 (code écrit à la main) au niveau 5 (une boîte noire qui transforme des specs en logiciel). Au niveau 3, le développeur relit le code produit par l'IA. Au niveau 4, il écrit une spec, s'absente 12 heures et vérifie si les tests passent."
  - q: "Comment StrongDM évite-t-il que les agents trichent avec les tests ?"
    a: "D'après Simon Willison (7 février 2026), l'équipe IA de StrongDM écrit des scénarios d'acceptation stockés hors du dépôt de code, comme un jeu de test « holdout » en apprentissage automatique. Les agents de code ne les voient pas, ce qui permet de juger le logiciel sans que l'agent ait pu s'y adapter."
  - q: "Peut-on faire tourner Claude Code toute la nuit sans surveillance ?"
    a: "Oui, en mode non interactif et avec un script qui gère les reprises. Dans le montage d'Angelo Lima, un script bash relance Claude Code quand la limite de 5 heures de l'abonnement Claude Max coupe la session, puis pousse, attend le pipeline vert, fusionne et déploie en dev. Une nuit de décembre 2026, il a ainsi fusionné et déployé cinq merge requests entre 21 h 48 et 5 h 35."
  - q: "Que manque-t-il pour passer d'une dark factory à 80 % à 100 % ?"
    a: "Selon l'expérience d'Angelo Lima, il manque des scénarios d'acceptation cachés aux agents, des agents testeurs qui utilisent l'application dans un navigateur, des jumeaux des services externes, une observabilité de production reliée à la chaîne, des garde-fous sur l'usine elle-même et un budget de tokens bien plus élevé. L'intention produit et la responsabilité (RGPD, sécurité) restent humaines."
---
Il est un peu plus de minuit, début décembre, et je regarde Telegram plus que mon écran. Sur mon NAS, un Celeron N5105 à quatre cœurs avec 16 Go de mémoire, tourne Hermes Agent, l'agent open source de Nous Research. Je lui écris en français, il transforme mes demandes en consignes pour Claude Code, et Claude Code développe une application web interne pour mon employeur, une plateforme de formation. Ce soir-là, une chaîne de scripts avance seule, étape après étape, jusqu'au déploiement.

Alors j'ai posé la question à l'agent : « Finalement le SDLC, Hermes, te demander des choses, et que tu produises via Claude Code que tu gouvernes. C'est une dark factory ? »

Sa réponse : « Presque. Une dark factory à 80 %, et les 20 % qui manquent sont ceux qui comptent. »

J'ai relancé : « Pour arriver à 100 % c'est quoi ? » Cet article est ma réponse, un peu plus longue que la sienne.

> **L'essentiel**
>
> - **Dark factory** : une usine qui tourne sans humains sur place. FANUC fonctionne ainsi depuis 2001. En janvier 2026, Dan Shapiro a repris le terme pour le dernier niveau d'automatisation du développement, « une boîte noire qui transforme des specs en logiciel ».
> - **Mon montage** : Hermes Agent (Nous Research) sur un NAS, piloté depuis Telegram, qui gouverne Claude Code en mode non interactif avec le framework SDLC de l'équipe (spec, plan, TDD, revues automatiques).
> - **Les chiffres** : du 2 au 4 décembre 2026, 17 merge requests fusionnées, 129 commits, 75 540 lignes ajoutées, 7 865 tests. Une nuit, cinq fusions et déploiements en dev entre 21 h 48 et 5 h 35, personne devant l'écran.
> - **Ce qui manque** : l'intention, l'œil sur le produit, les arbitrages de sécurité et de données personnelles, la surveillance de l'usine elle-même.
> - **Ma position** : pour une appli interne qui traite des données personnelles, je garde volontairement des humains dans la boucle.

## Qu'est-ce qu'une dark factory logicielle ?

L'image vient de l'industrie. Wikipédia définit le « lights-out manufacturing », ou dark factory, comme l'automatisation complète de la production, sans présence humaine sur le site. L'exemple que tout le monde cite est FANUC, le fabricant japonais de robots, [usine « lights-out » depuis 2001](https://en.wikipedia.org/wiki/Lights_out_(manufacturing)). Des robots y construisent d'autres robots, environ 50 par poste de 24 heures, et peuvent tourner sans surveillance jusqu'à 30 jours d'affilée.

Le 23 janvier 2026, Dan Shapiro a transposé l'image au logiciel dans [The Five Levels: from Spicy Autocomplete to the Dark Factory](https://www.danshapiro.com/blog/2026/01/the-five-levels-from-spicy-autocomplete-to-the-software-factory/). Son échelle va du niveau 0 au niveau 5 et suit l'analogie de la voiture autonome. Au niveau 3, on relit le code produit, et presque tout le monde plafonne là. Le niveau 4 est un robotaxi : « You write a spec. You argue with it about the spec. […] Then you leave for 12 hours, and check to see if the tests pass. » Au niveau 5, ce n'est plus vraiment une voiture : « It's a black box that turns specs into software. » Pour justifier le mot « dark », Shapiro cite FANUC, une usine où les humains ne sont, je traduis, « ni nécessaires ni bienvenus ».

Certains font déjà tourner ce niveau 5. Le 7 février 2026, Simon Willison a raconté [comment l'équipe IA de StrongDM construit du logiciel sans même regarder le code](https://simonwillison.net/2026/Feb/7/software-factory/). Leurs deux règles : « Code must not be written by humans » et « Code must not be reviewed by humans ». Pour juger le résultat, ils écrivent des scénarios stockés hors du dépôt, l'équivalent d'un jeu de test « holdout » en apprentissage automatique, que les agents de code ne voient jamais. Ils ont aussi construit un « Digital Twin Universe », des clones comportementaux des services tiers dont dépend leur logiciel : Okta, Jira, Slack, Google Docs, Google Drive et Google Sheets. Leur règle pratique fait sursauter. Si vous n'avez pas dépensé au moins 1 000 dollars de tokens aujourd'hui par ingénieur humain, votre usine peut mieux faire. Willison a fait le calcul, 20 000 dollars par mois et par ingénieur, et avoue que ça refroidit son intérêt.

## Ma stack : Hermes Agent, Claude Code, TDD et une chaîne de nuit

Sur cette échelle, je suis au niveau 4, avec des morceaux de 5.

Je parle à Hermes depuis Telegram. Hermes lance Claude Code (mon abonnement Claude Max) en mode non interactif, chaque fois dans un worktree git propre. Le framework SDLC de l'équipe impose le reste : une spec, un plan, des cycles TDD rouge puis vert, des revues automatiques de code et de sécurité par des sous-agents, et un agent dédié aux commits. Les portes (la spec, le plan), c'est moi qui les valide, ou je les délègue explicitement à Hermes.

Au-dessus, il y a ce que j'appelle la chaîne de nuit, un script bash. Pour chaque étape, Claude Code développe. Quand la limite de 5 heures du forfait coupe la session, la chaîne lit l'heure de reprise et redémarre seule. Ensuite elle pousse, ouvre la merge request, attend le pipeline vert en relançant jusqu'à deux fois un job en échec, fusionne et déploie en dev.

Les chiffres du 2 au 4 décembre 2026 : 17 merge requests fusionnées en un peu plus de deux jours, 129 commits hors merges, 75 540 lignes de code et de tests ajoutées, 362 fichiers de tests et 7 865 tests à la fin. Dans la nuit du 3 au 4, la chaîne a fusionné et déployé cinq fois entre 21 h 48 et 5 h 35, sans personne derrière l'écran.

Et personne ne lit le code. Je n'ai ouvert aucun fichier. C'est exactement la règle de StrongDM, et je la respecte sans l'avoir décidé.

Le NAS, lui, monte à 75 °C avec une charge de 6 sur 4 cœurs. La réflexion se fait chez Anthropic. Ce qui chauffe la machine, ce sont les suites de tests lancées en local.

## Ce que 7 865 tests verts ne voient pas : les 20 % humains

Si tout est automatique, qu'est-ce que je fais encore ? À relire mes messages de la semaine, toujours le même geste : j'ouvre l'appli et je clique.

D'abord l'intention. Tous les tests passaient sur l'écran d'édition de contenu. Je l'ouvre. On pouvait déplacer des éléments, les renommer, et pas en ajouter. Les écrans d'ajout existaient, testés eux aussi, et aucun lien n'y menait. Près de huit mille tests verts ne disent pas si quelqu'un peut se servir du produit.

L'œil, aussi. Le menu d'administration était vide. J'ai demandé un vrai tableau, puis un menu déroulant « qu'on voit que c'est un menu ». Aucun test ne pouvait échouer là-dessus : personne n'avait écrit ce que je voulais avant que je le voie.

Les arbitrages qui engagent, surtout. Une seule phrase a changé toute la sécurité d'un lot : « le manager voit uniquement l'avancement des gens qu'il gère ». Dans la foulée, le rôle formateur a perdu la vue de suivi que l'agent lui avait donnée de lui-même. Ailleurs, l'agent a fait remonter une question : faut-il cacher qu'un identifiant existe déjà ailleurs ? J'ai répondu « on laissera comme ça ». Une décision de sécurité, prise en quatre mots, et elle m'appartient.

Le plus troublant, c'est que l'usine le sait. Les sessions headless écrivent d'elles-mêmes des « alertes dette cognitive » : « tu as délégué tous les arbitrages d'un lot de sécurité, valides-tu ces deux choix ? ». La machine me demande de revenir dans la boucle.

Et l'usine elle-même. Un incident de la semaine est venu du script de déploiement. Une étape a échoué sans rien dire, le `cd` a sauté, et l'ancienne copie locale, vieille de deux semaines, est partie en dev pendant quelques minutes. Le code produit n'y était pour rien. Le correctif est un garde-fou : ne déployer que si `main` contient le commit attendu. Quand plus personne ne lit le code de l'application, il faut au moins lire celui de l'usine.

Un audit de sécurité à la demande a rendu 0 critique, 0 haute et 2 moyennes : deux formateurs de domaines différents pouvaient se gêner. La chaîne les a corrigées. C'est moi, en revanche, qui ai pensé à demander l'audit.

Restent les humains que j'ai laissés hors de la boucle, exprès. La validation de ma collègue designer, celle de l'IT, celle du délégué à la protection des données, et la mise en production. Je n'ai pas essayé de les automatiser.

## Comment passer d'une dark factory à 80 % à 100 % ?

Si je voulais vraiment éteindre la lumière, voici ce qu'il me faudrait, à peu près par ordre d'importance.

Des scénarios d'acceptation écrits par un humain et cachés aux agents, le « holdout » de StrongDM. Aujourd'hui, l'agent écrit les tests et le code qui les fait passer : il se note lui-même. Un jeu de scénarios qu'il ne voit jamais casserait ce cercle.

Des agents testeurs qui utilisent l'application dans un navigateur, comme un utilisateur. Toutes mes trouvailles de la semaine sont venues en cliquant. Un agent qui essaie d'ajouter un contenu aurait trouvé le lien manquant avant moi.

Des jumeaux des services externes. L'émulateur de base de données est un début, très loin du Digital Twin Universe.

Une observabilité de production qui renvoie les erreurs à l'usine, pour que la boucle se referme sur ce que vivent les utilisateurs. Et des garde-fous sur l'usine autant que sur le produit. Mon histoire de `cd` le montre, le pipeline de l'usine mérite ses propres tests.

Enfin, un budget. Mon forfait Max coupe toutes les 5 heures, et ma chaîne doit attendre la reprise. StrongDM vise 1 000 dollars par jour et par ingénieur. Je ne saurais pas justifier l'écart pour une appli interne.

Et la vraie question : est-ce que je veux ce 100 % ? Pour cette application, non. Elle manipule des données personnelles de salariés, leur progression, ce qu'en voit leur manager. Le 100 % retire l'humain de la boucle, et avec lui l'intention et le jugement sur l'usage, que je ne sais pas encore écrire dans une spec. Il retire aussi la responsabilité. Le RGPD demande un responsable de traitement, et je n'ai jamais vu un agent signer une analyse d'impact.

Mon rôle a glissé. Je n'écris plus de code et je n'en relis plus. Je conçois l'usine, je règle ses portes, et je suis son premier utilisateur. Ce métier me plaît, et je ne l'ai encore vu dans aucune fiche de poste.

## Développeur ou concepteur d'usine : ce que Claude Code change

Il y a un an, dans [mon analyse sur le remplacement des développeurs](/fr/ia-remplacement-developpeurs-analyse-critique/), j'écrivais que le human-in-the-loop était une nécessité structurelle. Je le pense toujours. Seulement, dans ma boucle, l'humain ne se tient plus entre l'agent et le code. Il se tient entre le produit et les gens qui vont s'en servir.

C'est assez proche de ce que je décrivais à propos du [Forward Deployed Engineer](/fr/forward-deployed-engineer-fde-metier/), dont la valeur tient à ce qu'il voit sur le terrain et fait remonter au produit. Si l'usine écrit le code, ce qui devient rare, c'est de savoir quoi lui demander et de reconnaître quand elle s'est trompée.

Sur les portes elles-mêmes, j'ai expliqué avec [Kaizen](/fr/kaizen-sdlc-ia-claude-code/) pourquoi je préfère les faire vérifier par du code plutôt que par la bonne volonté d'un agent. Et les [philosophies de travail avec l'IA](/fr/sdd-compound-engineering-bmad-philosophies-ia/) que je comparais au printemps prennent un autre relief quand plus personne ne lit le code : la spec devient le dernier texte qu'un humain lit en entier.

Reste la dette cognitive, et c'est elle qui m'empêche de dormir, plus que la température du NAS. 75 540 lignes en deux jours que je n'ai pas lues, c'est une base de code que je ne connais pas. Le jour où la chaîne calera sur un bug qu'aucun agent ne comprend, il faudra quelqu'un pour ouvrir les fichiers. Ce soir, je ne suis pas sûr que ce sera moi.

*Photo de couverture : robots KUKA soudant des caisses de BMW Série 3 à l'usine BMW de Leipzig, 2005. © BMW Werk Leipzig, [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:BMW_Leipzig_MEDIA_050719_Download_Karosseriebau_max.jpg), licence [CC BY-SA 2.0 DE](https://creativecommons.org/licenses/by-sa/2.0/de/deed.fr), recadrée.*
