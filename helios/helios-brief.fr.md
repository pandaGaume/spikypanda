# HELIOS : brief

*Spécifications fonctionnelles et techniques. État au 11 novembre 2026.*

Ce brief dit ce que HELIOS doit faire, comment il se construit avec les briques qui existent aujourd'hui, et ce qu'il reste à faire. Il ne remplace pas les documents de conception de mai 2026 (`project-overview.fr.md`, `agent-manifest-v1.fr.md`, `isimgraph-v2-notes.fr.md`, `sim-framework-api-v2.draft.fr.md`) : il les met à jour et signale les points où ce qui a été construit depuis conduit à les modifier.

---

## 0. Comment lire ce brief

Chaque fonction et chaque élément technique porte un statut.

| Statut | Sens |
|---|---|
| **Démontré** | Exécuté sur du matériel réel avec un modèle de langage réel ; l'enregistrement est conservé. |
| **Implémenté** | Le code existe dans un dépôt, avec ses tests quand c'est précisé. |
| **Spécifié** | Décrit dans un document de ce répertoire, pas de code. |
| **À concevoir** | Besoin identifié, ni spécifié en détail ni codé. |

Trois dépôts sont cités : `spikypanda` (ce dépôt, le simulateur), `CyanMycelium` (l'exécution sur microcontrôleur) et `co2-scrubber-governed-agent` (une démonstration publique sur un épurateur de CO2 réel, appelée ici « la démonstration de l'épurateur »).

Quelques mots sont gardés en anglais parce que le code les emploie. Le **broker** est le serveur par lequel passe chaque appel d'outil : il vérifie qui appelle, quel outil et sur quelle ressource, puis transmet ou refuse. Un **slot** est un service publié sur le broker sous un nom. Le **harness** est la couche de code qui entoure un modèle de langage : elle choisit les outils qu'il voit, vérifie chacune de ses propositions et enregistre tout. **MCP** (Model Context Protocol) est le protocole standard par lequel un modèle de langage appelle des outils.

---

## 1. HELIOS en un paragraphe

HELIOS est le jumeau numérique d'un système de support vie en boucle fermée pour un habitat lunaire ou martien. Le procédé capte le CO2 expiré par l'équipage, le fait réagir avec de l'hydrogène dans un réacteur de Sabatier pour produire du méthane et de l'eau, et électrolyse l'eau pour régénérer l'hydrogène et fournir l'oxygène. Treize équipements composent la boucle. Vingt-huit agents les surveillent, les règlent et les protègent, répartis en cinq niveaux : le niveau le plus proche de la machine ne raisonne pas et détient l'autorité sur les actions de survie ; le niveau qui raisonne le mieux, un modèle de langage, n'a aucune autorité directe sur la sécurité. HELIOS sert à la recherche (contrôle, architecture spatiale, interaction entre un équipage et un système autonome), à la démonstration, et à préparer un système déployable sur du matériel embarqué.

**Où en est HELIOS.** Le socle du simulateur est implémenté. La partie « air de l'habitat » (équipage, cabine, épurateur de CO2) est implémentée et a été reliée à une carte réelle. Le cœur chimique de la boucle (électrolyse, Sabatier, séparation, purification) et les 28 agents du manifest ne sont pas implémentés.

---

## 2. Spécifications fonctionnelles

Ce que HELIOS doit faire, fonction par fonction.

### A. Simuler la boucle

| N° | Fonction | Statut | Précision |
|---|---|---|---|
| HF-01 | Composer un système par assemblage de sous-systèmes, un sous-système pouvant servir de nœud dans un système plus grand | Implémenté | Le graphe d'exécution de SpikyPanda est déjà composable de cette façon. |
| HF-02 | Intégrer dans le temps un ensemble de nœuds à état continu, avec un solveur choisi indépendamment des nœuds | Implémenté | Solveur Cash-Karp à pas adaptatif, ordre mesuré 5,02 pour un ordre théorique de 5. |
| HF-03 | Décrire un système dans un fichier, sans recompiler pour une variante | Implémenté | Documents de graphe validés, construits et exécutés sans éditeur. |
| HF-04 | Simuler l'air d'un habitat : production de CO2 par personne et par activité, épuration, échanges entre deux volumes par une ventilation ou un sas | Implémenté, avec tests | C'est la seule partie du procédé HELIOS qui tourne aujourd'hui. |
| HF-05 | Simuler les treize équipements du procédé CO2 vers CH4, avec leurs deux boucles de recyclage (eau, gaz non convertis) | Spécifié | Le plugin HELIOS est volontairement vide en version 0.1. |
| HF-06 | Transporter sur chaque liaison un flux à plusieurs espèces chimiques, avec température et pression, et refuser un branchement incohérent | Spécifié, en partie implémenté | Le registre des espèces existe. Le type de liaison chimique n'existe pas encore. |
| HF-07 | Vérifier à chaque pas la conservation de la masse par espèce et de l'énergie | Implémenté pour le principe | Un nœud moniteur de conservation existe. Le graphe d'habitat conserve le CO2 de ses deux volumes. La vérification sur la boucle complète attend HF-05. |
| HF-08 | Monter en fidélité par niveaux : premier ordre, puis cinétique d'Arrhenius, puis thermodynamique complète | Spécifié | Le niveau 1 est celui du solveur actuel. Les solveurs pour systèmes raides ne sont pas commencés. |
| HF-09 | Injecter une panne dans un équipement simulé | Implémenté pour les machines tournantes | Les nœuds de moteur acceptent des défauts injectés. Les défauts d'un équipement chimique attendent HF-05. |
| HF-10 | Sauvegarder l'état d'une simulation et y revenir | Implémenté comme nœud | |
| HF-11 | Analyser la dynamique : linéarisation, modes propres, décomposition en modes dynamiques | Spécifié | |
| HF-12 | Simuler la variante à catalyseur fabriqué sur place (zéolithe lunaire et nickel recyclé), avec l'inventaire de nickel comme invariant | Spécifié | |

### B. Surveiller, régler et protéger chaque équipement

| N° | Fonction | Statut | Précision |
|---|---|---|---|
| HF-20 | Faire tourner un agent au plus près de son équipement, sur microcontrôleur, sans dépendre du réseau | Implémenté pour un équipement | La carte de l'épurateur. Aucun des 28 agents du manifest n'est écrit. |
| HF-21 | Quatre types d'agents : observateur, conseiller, régulateur, sécurité | Spécifié | Le schéma de manifest étendu reste à formaliser. |
| HF-22 | Un agent de sécurité a autorité sur les autres et sur toute commande venue d'au-dessus | Démontré pour un équipement | La carte de l'épurateur refuse une commande hors de son enveloppe au lieu de l'écrêter, et impose la pleine vitesse quand le CO2 est critique, quel que soit le demandeur. |
| HF-23 | Arbitrer entre plusieurs agents qui visent le même actionneur | Implémenté comme nœud | Un nœud arbitre existe. Il n'a pas été exercé sur un cas à six agents comme celui du réacteur. |
| HF-24 | Surveiller une propriété de la boucle entière : bilan de masse, bilan d'énergie, chaîne thermique | Spécifié | Les trois agents de boucle ne sont pas écrits. |
| HF-25 | Choisir pour chaque agent le moyen le plus simple : une formule, une règle, ou un modèle appris | Spécifié | Confirmé par la pratique : la protection de l'épurateur est une règle, et son indicateur d'encrassement est un modèle appris. |
| HF-26 | Détecter la dégradation d'une machine tournante par sa signature de courant ou de vibration | Implémenté hors HELIOS | Le produit de surveillance de moteurs de SpikyPanda le fait. C'est le point de départ de l'agent K401-BEARING-HEALTH. |

### C. Mettre en service un équipement

Cette famille de fonctions n'existait pas dans la conception de mai. Elle vient de la démonstration de l'épurateur et s'applique à chacun des treize équipements.

| N° | Fonction | Statut |
|---|---|---|
| HF-30 | Un équipement qui se raccorde s'annonce lui-même à la station, avec son descripteur et son emplacement | Démontré |
| HF-31 | La station ouvre une mise en service quand un équipement qui agit n'a pas de jumeau numérique qualifié. La règle est écrite, sans modèle de langage. | Implémenté, avec tests |
| HF-32 | Un agent rédige la procédure d'essai : paliers, bornes, conditions d'arrêt. Des règles en code la jugent avant toute lecture humaine. | Démontré |
| HF-33 | Deux personnes décident, par rôle nommé : le responsable scientifique approuve la procédure exacte, puis le commandant autorise le lancement. Une approbation ne lance rien. | Démontré |
| HF-34 | L'essai est exécuté commande par commande à travers le broker ; l'équipement revalide chaque commande | Démontré |
| HF-35 | Un essai est terminé quand ses paliers ont été observés, pas quand ils ont été demandés | Démontré |
| HF-36 | Un agent propose un jumeau numérique ajusté sur la télémétrie de l'essai ; le code mesure l'écart et rejette ce qui dépasse le seuil | Démontré sur une télémétrie simulée |
| HF-37 | La station valide le jumeau proposé sur des mesures qui n'ont pas servi à l'ajuster, puis un commandant décide de l'installer | Implémenté, avec tests ; aucune exécution réelle retenue |

### D. Diriger un scénario d'entraînement

| N° | Fonction | Statut | Précision |
|---|---|---|---|
| HF-40 | Un modèle de langage conduit un scénario de crise : il injecte des pannes, fixe des objectifs, simule les communications avec le sol | Spécifié | Le directeur de scénario n'est pas écrit. |
| HF-41 | Toute action du modèle passe par une surface d'outils qui la valide avant de toucher la simulation | Démontré dans un autre rôle | Dans la démonstration, un modèle supervise une mise en service à travers le broker. Le mécanisme est celui que le directeur de scénario demande. |
| HF-42 | Le modèle lit les sorties des agents observateurs, jamais il ne modifie un agent régulateur ou de sécurité | Démontré pour le principe | Le harness cache à un agent les outils qui ne sont pas de son rôle. |
| HF-43 | Rejouer un scénario à l'identique, à partir d'un fichier relu et de son empreinte | Implémenté | La démonstration tient ses scénarios dans des fichiers relus, listés avec leur empreinte sha256. |
| HF-44 | Produire un compte rendu de séance : décisions prises, signaux ignorés, alternatives | Spécifié | |
| HF-45 | Changer de fournisseur de modèle sans toucher au code | Démontré | La même démonstration a tourné avec Claude et avec NVIDIA Nemotron. |

### E. Superviser

| N° | Fonction | Statut | Précision |
|---|---|---|---|
| HF-50 | Une salle de contrôle montre l'état de la boucle, les alarmes et les questions posées aux personnes | Implémenté pour l'épurateur | Dans un navigateur. |
| HF-51 | Répondre à une question de la station par un clic, un texte ou la voix | Implémenté | |
| HF-52 | Suivre les personnes exposées pendant un essai (présence par local, fréquence cardiaque) et publier un verdict, sans jamais arrêter l'essai soi-même | Implémenté avec un fournisseur simulé | |
| HF-53 | Superviser en réalité virtuelle, puis en réalité augmentée devant l'équipement | Spécifié | |
| HF-54 | Mesurer la charge cognitive et la conscience de la situation de l'opérateur (NASA-TLX, SAGAT) | Spécifié | |

### F. Tracer et prouver

| N° | Fonction | Statut |
|---|---|---|
| HF-60 | Journaliser chaque appel avec l'une de trois issues : la politique refuse, l'équipement refuse, l'appel aboutit | Démontré |
| HF-61 | Conserver les requêtes complètes envoyées au modèle, les outils offerts, les réponses et les résultats | Démontré |
| HF-62 | Tenir chaque constante dans un seul fichier, avec sa valeur, son unité, sa source et son statut de revue | Implémenté pour la cabine, l'habitat et la protection de l'épurateur |
| HF-63 | Vérifier hors ligne le dossier d'une exécution | Démontré |

---

## 3. Spécifications techniques

Comment chaque niveau de HELIOS se construit, avec ce qui existe.

### 3.1 Niveau 0 : le simulateur

Le second jet de l'API du framework (`sim-framework-api-v2.draft.fr.md`, 30 mai 2026) découpe le travail en dix pièces, F1 à F10. Voici leur état dans le code.

| Pièce | Objet | État | Où |
|---|---|---|---|
| F1 | Nœud à état continu qui expose sa dérivée au solveur | Implémenté | `packages/dev/core/src/sim/sim.interfaces.ts`, `integrable-runtime.node.ts` |
| F2 | Composition d'un graphe dans un graphe | Implémenté | graphe d'exécution du cœur |
| F3 | Solveur attaché à la session, Cash-Karp adaptatif | Implémenté | `solver.attachment.ts`, `solver.registry.ts`, `rk4-adaptive.solver.ts` |
| F4 | Flux chimique à plusieurs espèces comme type de liaison | En partie | Le registre des espèces existe (`chemical.species.ts`). Le type de liaison et son contrôle au branchement ne sont pas faits. |
| F5 | Export d'un sous-graphe en modèle ONNX | En partie | Fait pour les graphes de calcul ; pas pour un graphe de simulation quelconque. |
| F6 | Famille de classes pour les équipements de procédé : réacteur, épurateur, échangeur, compresseur, séparateur, mélangeur, réservoir | Non commencé | C'est le verrou du procédé CO2 vers CH4. |
| F7 | Contrôle de conservation | Implémenté comme nœud | `packages/dev/plugins/logic/src/sim/conservation-monitor.node.ts` |
| F8 | Sauvegarde et restauration de l'état | Implémenté comme nœud | `packages/dev/plugins/logic/src/sim/snapshot.node.ts` |
| F9 | Plusieurs cadences dans un même graphe | En partie | Un diviseur de cadence existe. |
| F10 | Atmosphères de locaux et passages entre locaux | Implémenté, avec tests | `packages/dev/plugins/physics/src/scene` |

Nœuds à état continu déjà écrits sur ce socle : batterie, onduleur et moteurs, épurateur, air de cabine, atmosphère et passages entre locaux.

Ce qui manque au niveau 0 pour HELIOS : la pièce F6, la fin de F4, un solveur pour systèmes raides (nécessaire dès que la cinétique d'Arrhenius entre dans le réacteur), et les outils d'analyse spectrale.

### 3.2 Niveau 1 : l'agent sur son équipement

La carte de l'épurateur donne le patron à reprendre pour chaque équipement.

| Élément | Ce qui est construit |
|---|---|
| Matériel | ESP32-S3, pont en H, mesure de courant, moteur et turbine réels |
| Exécution de modèles | CyanMycelium, C++17. Sur ESP32-S3 il occupe entre 143 et 222 ko selon la configuration, hors modèles. |
| Lien avec le reste | La carte se publie elle-même sur le broker, en connexion sortante, par un client C99 qui prend 7,4 ko de code et 13 ko de mémoire vive. Elle trouve le broker par une diffusion sur le réseau local. |
| Ce qu'elle expose | Ses états comme ressources, ses commandes comme outils, ses alarmes comme notifications. Les mesures brutes de courant ne quittent pas la carte. |
| Protection | Une règle compilée dans le firmware : refus au lieu d'écrêtage, pleine vitesse imposée en état critique. Un outil permet de demander ce que la carte ferait d'une commande, sans l'exécuter. |
| Indicateur de santé | Un modèle appris qui estime l'encrassement à partir du courant |

Conséquence pour les 28 agents : un agent de niveau 1 est un slot, publié par la carte de son équipement, dont les sorties du manifest (`flow_anomaly`, `runaway_risk`, `catalyst_activity`) sont des ressources, et dont les actions sont des outils que la carte valide elle-même.

Une protection plus complète que celle par la vitesse est écrite et testée sur une carte simulée, pas encore portée dans le firmware : la carte n'accepte une baisse ou un arrêt borné que si sa propre prévision garde le CO2 sous la ligne d'alerte avec une marge. Elle estime elle-même ce que l'équipage émet à partir de ses mesures, et relance seule. Cette forme de protection, où la carte prévoit au lieu de comparer à un seuil, est celle qu'il faut à R601-RUNAWAY-PREVENTION.

Cibles : seul l'ESP32-S3 est mesuré sur carte. Le STM32H7 et le processeur spatial HPSC sont visés ; aucun portage n'existe.

### 3.3 Niveau 2 : la station

| Élément | Ce qui est construit |
|---|---|
| Registre | La station inscrit chaque équipement avec son chemin et son descripteur. Les chemins suivent la norme de nommage industriel ISA-95. Exemple de la démonstration : `/habitat/lab/eclss/scrubber-1`. |
| Questions | La station pose une question à un rôle, pas à qui répond le premier. Les rôles et leurs titulaires sont dans un fichier relu. |
| Jumeau | Un slot fait tourner le graphe de simulation et répond à des questions du type « dans combien de temps le CO2 atteint-il la ligne d'alerte ». Ses réponses portent l'empreinte de leurs entrées. |
| Bibliothèque | Des fiches signées (méthodes d'essai, limites de CO2 publiées par la NASA, fiche technique de l'épurateur) dont chaque fait est cité par son identifiant |
| Broker | `@cyanmycelium/mcp-broker` 1.11.0. Autorisation selon qui appelle, quelle capacité d'outil et quelle ressource. |

Les trois agents de boucle du manifest (bilan de masse, bilan d'énergie, chaîne thermique) trouvent ici leur place : ce sont des nœuds du jumeau, branchés sur le moniteur de conservation, dont la station publie les verdicts.

### 3.4 Niveau 3 : les modèles de langage

| Élément | Ce qui est construit |
|---|---|
| Boucle de décision | Un graphe à douze étapes : observer, interroger le modèle, juger la proposition, exécuter par le broker, observer le résultat, évaluer, mémoriser |
| Rôles joués | Superviseur d'une mission, rédacteur de procédure, rédacteur de graphe de simulation, rédacteur de code, relecteur de cohérence |
| Outils du simulateur | `@spiky-panda/mcp` : catalogue des nœuds, recherche d'un nœud par la grandeur voulue, validation, construction et exécution d'un document de graphe |
| Fournisseur | Un fichier de profil par fournisseur. Un modèle par usage. La description des outils est adaptée à la famille du modèle et à la langue. |
| Arrêts | Limite de décisions par mission, arrêt après quatre propositions identiques refusées |

Le directeur de scénario de HELIOS est un rôle de plus dans ce harness. Ses outils spécifiés en mai (`inject_fault`, `set_objective`, `broadcast_comm`, `observe_trainee_actions`, `adjust_difficulty`, `snapshot`, `restore`, `query_agent_state`) ne sont pas écrits. Deux d'entre eux ont déjà leur mécanisme côté simulateur : l'injection de défaut et la sauvegarde d'état.

### 3.5 Niveau 4 : les personnes

Construit : une salle de contrôle dans un navigateur, les questions par rôle, la réponse par clic, texte ou voix, une page de suivi médical. Non construit : le plugin Unreal (sa structure est posée dans CyanMycelium, il n'est pas fonctionnel), la réalité virtuelle, la réalité augmentée, les instruments de mesure de la charge cognitive.

### 3.6 Les cinq couches entre un modèle et un actionneur

Une proposition d'un modèle de langage traverse, dans cet ordre : les outils que le harness lui montre, les règles du harness, l'autorisation d'une personne quand l'opération est protégée, la politique du broker, puis l'enveloppe de la carte. C'est la forme construite de la propriété d'inversion que décrit `embodied-ai-architecture.fr.md`.

---

## 4. Ce que les travaux récents changent dans la conception de mai

| Dans la conception de mai | Ce qui a été construit ou appris | Conséquence pour HELIOS |
|---|---|---|
| Le MQTT relie tous les runtimes. | Les commandes, les états et les alarmes passent par le broker MCP, qui autorise et journalise chaque appel. | Garder le MQTT pour la télémétrie à haut débit. Tout ce qui commande ou qui engage une décision passe par le broker. |
| Un seul manifest JSON est lu par les trois runtimes. | Trois objets existent aujourd'hui : le document de graphe, le descripteur de l'équipement, et les descriptions d'outils par modèle et par langue. | Redéfinir le manifest comme l'index de ces trois objets pour un agent donné. À concevoir. |
| Chaque agent est « un fichier ONNX et un manifest ». | La protection construite est une règle compilée, pas un modèle appris. | Écrire que les agents de sécurité sont des règles ou des formules, relues, jamais un modèle appris. La fiche projet le permettait ; il faut le poser comme règle. |
| L'agent de sécurité coupe sur un seuil. | Un arrêt d'épurateur est lui-même un danger. La protection utile prévoit l'effet de la commande et garde une marge. | Spécifier chaque agent de sécurité par ce qu'il protège (une grandeur physique et sa limite), pas par l'action qu'il déclenche. |
| Le modèle de langage a un seul rôle : diriger un scénario d'entraînement. | Des modèles ont tenu plusieurs rôles, dont superviser une opération sur du matériel et rédiger une procédure d'essai. | Le modèle reste hors de la boucle de contrôle, comme prévu. Mais HELIOS peut lui confier la mise en service et la rédaction de procédures, sous autorisation humaine. |
| La mise en service n'est pas traitée. | Elle est démontrée de bout en bout sur un équipement. | Ajouter la mise en service aux fonctions de HELIOS (famille C ci-dessus), pour chacun des treize équipements. |
| Le niveau humain est décrit par la réalité virtuelle. | L'autorité humaine est un mécanisme : des rôles nommés, des questions, des décisions enregistrées avec l'empreinte de ce qui est approuvé. | La réalité virtuelle devient une interface sur ce mécanisme, pas le mécanisme. |
| Les constantes sont dans le texte des documents. | Chaque constante de la cabine et de la protection est dans un fichier, avec sa source et son statut de revue. | Faire de même pour le procédé : fenêtres de température et de pression, constantes cinétiques, seuils des agents. |
| L'habitat est une frontière du schéma de procédé. | L'équipage et l'air de la cabine sont des nœuds. La démonstration les alimente avec les charges métaboliques publiées par la NASA. | Ajouter l'habitat au schéma comme consommateur d'oxygène et source de CO2. C'est lui qui donne son sens à la limite de pureté de l'oxygène. |
| Le runtime embarqué est en C++14 et prend « 50 à 300 KB ». | C++17, et 143 à 222 ko mesurés sur ESP32-S3. | Corrigé dans la fiche projet. |
| Le plugin Unreal héberge le simulateur. | Le jumeau de la démonstration tourne dans un navigateur. Le plugin Unreal de CyanMycelium n'est pas fonctionnel. | Décider si Unreal doit héberger le simulateur, ou seulement se brancher sur le broker comme un client de plus. À concevoir. |

---

## 5. État équipement par équipement

Pour chaque équipement du schéma de procédé : ce qui est simulé, combien d'agents le manifest prévoit, et ce qui existe de plus proche.

| Repère | Équipement | Simulation | Agents prévus | Ce qui existe de plus proche |
|---|---|---|---|---|
| (hors schéma) | Habitat : équipage et air de cabine | Implémenté, avec tests | 0 | C'est la partie faite. |
| C-301 | Capture du CO2 de l'habitat | Un nœud épurateur existe. Il modélise un taux de retrait proportionnel à la commande, atteint avec un retard du premier ordre, pas un sorbant qui se sature et se régénère. | 2 | Une carte réelle avec moteur, sa protection, son indicateur d'encrassement et sa mise en service démontrée. Le CO2 y est simulé : la carte n'a pas de capteur de CO2. |
| K-401 | Compresseur de CO2 | Non | 2 | Nœuds de moteur avec défauts injectés, et détection par signature de courant. Point de départ de K401-BEARING-HEALTH. |
| W-101 | Purification de l'eau | Non | 2 | L'estimation d'encrassement d'un filtre par un modèle appris, faite pour l'épurateur, est la même question que W101-FILTER-HEALTH. |
| E-201 | Électrolyseur | Non | 3 | Rien. |
| V-201 | Sécheur d'hydrogène | Non | 1 | Rien. |
| V-202 | Sécheur d'oxygène et réservoir | Non | 2 | Le nœud d'atmosphère tient la composition d'un volume. |
| C-302 | Capture du CO2 de l'atmosphère martienne | Non | 2 | Rien. |
| M-501 | Mélangeur | Non | 1 | Rien. L'agent est une simple division avec seuil. |
| R-601 | Réacteur de Sabatier | Non | 6 | Rien pour la chimie. La protection par prévision de l'épurateur est le modèle de l'agent de sécurité. |
| E-701 | Condenseur | Non | 1 | Rien. |
| V-701 | Séparateur d'eau | Non | 1 | Rien. |
| V-801 | Séparateur de gaz | Non | 1 | Rien. |
| V-901 | Purification du méthane | Non | 1 | Rien. |
| (boucle) | Bilans de masse, d'énergie, chaîne thermique | Moniteur de conservation implémenté | 3 | Vérifié sur le CO2 de deux volumes d'habitat. |

Lecture : un équipement sur treize a une contrepartie réelle, et aucun des 28 agents n'existe sous la forme que décrit le manifest. Ce qui est acquis est le patron, valable pour tous : comment un équipement se raccorde, se protège, se met en service et se laisse superviser.

---

## 6. La feuille de route en 13 sprints, révisée

| Sprint | Contenu prévu en mai | État | Ce qui reste |
|---|---|---|---|
| 1 | Socle du framework | Fait pour l'essentiel | Nœuds à état, solveur adaptatif, composition, documents de graphe et moniteur de conservation existent. |
| 2 | Procédé au niveau 1 | Non commencé | Finir le flux chimique (F4), écrire la famille d'équipements de procédé (F6), puis les nœuds. |
| 3 | Outils spectraux | Non commencé | |
| 4 | Runtime d'agents générique | Primitives faites | Arbitre, bus d'alertes et arrêt d'urgence existent comme nœuds. Le schéma de manifest et son chargeur restent à faire. |
| 5 | Premiers agents HELIOS | Non commencé | Aucun des huit agents prioritaires. Le patron de l'agent de sécurité est acquis. |
| 6 | Plugin Unreal | Non fonctionnel | Voir la décision à prendre en section 7. |
| 7 | Réalité virtuelle | Non commencé | |
| 8 | Direction de scénario | Fondations faites | Harness, outils du simulateur, changement de fournisseur et fichiers de scénario existent. Le directeur et ses huit outils restent à écrire. |
| 9 | Cinétique réaliste | Non commencé | Un solveur pour systèmes raides est à écrire. |
| 10 à 13 | Variante lunaire, réalité augmentée, modèle de substitution, portage spatial | Non commencé | |

Deux chantiers qui n'étaient pas dans la feuille de route sont apparus, et ils sont avancés : la liaison gouvernée entre agents et équipements (le broker), et la mise en service.

**Ordre proposé pour la suite.** C'est une proposition, à discuter.

1. **Finir le premier équipement.** Porter la protection par prévision dans le firmware de l'épurateur et lui donner un capteur de CO2. C-301 devient alors le premier équipement de HELIOS entièrement réel.
2. **Ouvrir le cœur chimique par le réacteur.** Écrire le flux chimique et la famille d'équipements, puis le réacteur de Sabatier au niveau 1. C'est l'équipement le plus critique, et c'est lui qui dira si le solveur actuel suffit.
3. **Fermer une première boucle simulée.** Électrolyseur, mélangeur, réacteur, condenseur, avec le recyclage de l'eau, et le bilan de masse comme critère d'acceptation.
4. **Écrire l'agent de sécurité du réacteur** comme une règle par prévision, sur le modèle de l'épurateur, et le soumettre à des demandes dangereuses venues du niveau 3.
5. **Écrire le directeur de scénario** sur le harness, avec trois scénarios relus avant d'en viser quinze.
6. **Décider de la place d'Unreal** avant d'y investir.

---

## 7. Ce qui reste à décider

1. **Le manifest.** Le format de mai (un fichier lu par trois runtimes) ne correspond plus à ce qui est construit. Faut-il le redéfinir comme l'index d'un document de graphe, d'un descripteur d'équipement et de descriptions d'outils ?
2. **Unreal.** Héberger le simulateur dans Unreal, comme prévu, ou brancher Unreal sur le broker comme un client parmi d'autres ?
3. **Le nom de la démonstration.** L'épurateur est-il la première tranche de HELIOS, ou une démonstration à part ? Ce brief le traite comme une démonstration à part dont HELIOS reprend le patron.
4. **L'habitat dans le schéma de procédé.** L'ajouter comme équipement à part entière ?
5. **La licence.** HELIOS s'annonce ouvert dès le premier commit. Le plugin HELIOS appartient aux paquets `@spiky-panda`, sous Business Source License 1.1 depuis le 20 septembre 2026.

---

## 8. Limites à garder en tête

- Une mise en service complète est enregistrée, le 27 octobre 2026. C'est une exécution de référence, pas une mesure de fiabilité.
- Dans cette exécution, le CO2 de la cabine est simulé. Seuls le moteur, la turbine, le courant et la carte sont physiques.
- Le profil d'essai était donné par l'opérateur. Le modèle a choisi ses appels et rédigé la procédure.
- Le jumeau proposé par un agent a été jugé sur une télémétrie simulée, pas sur des mesures physiques.
- Plusieurs valeurs de la protection par prévision attendent la revue d'un ingénieur : la marge de reprise, les bornes de pression, la latence de relance, la durée maximale d'un arrêt.
- Aucun équipement chimique de la boucle n'est simulé. Tout ce que ce brief dit du réacteur, de l'électrolyseur et de la séparation reste une spécification.

---

## Sources

- Simulateur : `packages/dev/core/src/sim`, `packages/dev/plugins/physics/src/lifesupport`, `packages/dev/plugins/physics/src/scene`, `packages/dev/plugins/logic`, `packages/dev/plugins/control`, `packages/dev/plugins/helios/src/index.ts`, `packages/dev/mcp/src`, `report/phase7/phase7-solver-certification.md`.
- Démonstration de l'épurateur : [`co2-scrubber-governed-agent`](https://github.com/pandaGaume/co2-scrubber-governed-agent), en particulier `docs/ARCHITECTURE.md`, `docs/STATUS.md`, `docs/REPOSITORY-REVIEW.md` et `docs/evidence/commissioning-2026-10-27/`.
- Exécution embarquée : dépôt CyanMycelium, `integrations/esp32/samples/scrubber` et `doc/esp32_size_optimization.md`.
- Conception : les documents de mai 2026 de ce répertoire.

*Relevé fait par lecture des dépôts le 11 novembre 2026. Aucun test relancé pour ce brief.*
