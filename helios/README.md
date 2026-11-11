# HELIOS

*Digital twin pour les systèmes de support vie en boucle fermée destinés aux habitats lunaires et martiens.*

HELIOS est conçu pour simuler une boucle ECLSS complète qui convertit le CO2 expiré en méthane et oxygène par la réaction de Sabatier couplée à l'électrolyse de l'eau. La conception distribue vingt-huit agents autonomes sur les équipements du procédé, prévus pour être déployés sans modification sur microcontrôleur, dans un digital twin Unreal, ou dans l'environnement de conception. Une couche de direction de scénario pilotée par modèle de langage doit générer des scénarios d'entraînement crise adaptatifs.

HELIOS s'appuie sur SpikyPanda (graphes de simulation) et CyanMycelium (exécution embarquée). Non-ITAR par construction. Les licences de chaque brique sont détaillées en fin de document.

Ce répertoire est autonome. Il rassemble toute la documentation HELIOS et peut être extrait tel quel vers un dépôt séparé (cible : `github.com/iofmars/helios`).

## État au 11 novembre 2026

HELIOS est une conception documentée. La boucle complète n'est pas implémentée. Trois choses existent autour d'elle.

| Élément | État | Où |
|---|---|---|
| Architecture, procédé, manifest des 28 agents, framework de simulation | Spécifié | ce répertoire |
| Nœuds de support vie : équipage, épurateur de CO2, air de cabine, atmosphère, échanges entre volumes | Implémenté, avec tests | `packages/dev/plugins/physics/src/lifesupport`, `packages/dev/plugins/physics/src/scene` |
| Primitives génériques issues du premier plugin HELIOS : moniteur de conservation, bus d'alertes, arbitre, arrêt d'urgence, instantané et restauration | Implémenté comme nœuds | `packages/dev/plugins/logic`, `packages/dev/plugins/control` |
| Solveur Cash-Karp à pas adaptatif | Implémenté ; ordre mesuré 5,02 pour un ordre théorique de 5 | `report/phase7/phase7-solver-certification.md` |
| Procédé CO2 vers CH4 : électrolyseur, capture, compresseur, réacteur de Sabatier, condenseur, purification | Non implémenté | `packages/dev/plugins/helios` (plugin volontairement vide en V0.1) |
| Les 28 agents du manifest, la direction de scénario, le plugin Unreal, la couche VR/AR | Non implémenté | |

**Une démonstration voisine.** L'architecture en cinq niveaux que HELIOS décrit a tourné sur un équipement réel dans une démonstration publique distincte, [`co2-scrubber-governed-agent`](https://github.com/pandaGaume/co2-scrubber-governed-agent). Le scénario est celui d'un habitat lunaire : un épurateur de CO2 est raccordé à la station, un modèle de langage supervise sa mise en service, et il n'agit qu'à travers un serveur d'autorisation. Deux personnes approuvent puis autorisent l'essai. La carte électronique garde le dernier mot sur son moteur. Le moteur, la turbine et la carte sont réels ; l'atmosphère de la cabine est simulée. Une mise en service complète a été enregistrée le 27 octobre 2026, avec un dossier vérifiable hors ligne.

Cette démonstration n'est pas HELIOS : elle ne contient ni le réacteur de Sabatier, ni les 28 agents, ni la direction de scénario. Elle montre que la propriété centrale de l'architecture, à savoir que le niveau qui raisonne le mieux a le moins d'autorité sur la machine, tient sur du matériel.

## Structure du répertoire

```
helios/
├── README.md                        ce fichier
├── helios-brief.fr.md               brief : spécifications fonctionnelles et techniques, état à jour
├── project-overview.fr.md           fiche projet complète
├── embodied-ai-architecture.fr.md   cadre conceptuel IA incarnée multi-niveau
├── isimgraph-v2-notes.fr.md         design du framework de simulation
├── agent-manifest-v1.fr.md          spec des 28 agents distribués
├── sim-framework-api-v1.draft.md    API du framework de simulation, premier jet
├── sim-framework-api-v2.draft.md    API du framework de simulation, second jet (EN)
├── sim-framework-api-v2.draft.fr.md API du framework de simulation, second jet (FR)
├── website-brief.fr.md              brief de design du site web
├── website-copy.fr-en.md            contenu rédigé du site (FR/EN)
├── website-visuals-specs.fr.md      specs des visuels du site
├── figures/
│   ├── pfd.png                          schéma du procédé (PFD)
│   ├── lunar-base-overview.webp                  vue d'ensemble d'une base lunaire (illustration)
│   ├── shackleton-base-phase-1.fr.webp           la même base, annotée en français (illustration)
│   ├── helios-closed-loop-overview.fr.webp       HELIOS : la base, la boucle fermée et des chiffres cibles (illustration)
│   └── helios-autonomous-habitat-status.fr.webp  HELIOS : la boucle CO2 vers CH4, 13 équipements, 28 agents, statut au 11 novembre 2026 (illustration)
├── 3d/
│   ├── build_helios_base.py             script Blender qui construit la base, en deux niveaux de détail
│   ├── helios-base-low.png              rendu de la version low poly
│   ├── helios-base-high.png             rendu de la version affinée
│   └── helios-base-*-eclss.png          vues rapprochées de la plateforme ECLSS
└── private/                         documents de travail
```

Le dossier `3d/` contient un modèle de la base construit entièrement par script dans Blender, à partir de l'illustration `helios-autonomous-habitat-status.fr.webp`. Les dimensions sont lues sur l'image, pas tirées d'un plan, et le détail des équipements est plausible, pas dimensionné. Les fichiers `.blend` ne sont pas versionnés : le script les reconstruit (`blender --python build_helios_base.py -- low` ou `-- high`).

Les quatre vues de la base lunaire sont des images de synthèse, faites pour la présentation. Elles ne représentent ni une installation existante ni une télémétrie. Les valeurs qu'elles affichent (puissance installée, taux de recyclage, productions journalières, visibilité solaire, échelle) sont des cibles ou des ordres de grandeur, pas des résultats : l'état réel du projet est celui de `helios-brief.fr.md`.

## Documents et ordre de lecture

Pour savoir où en est HELIOS et comment il se construit aujourd'hui, commencer par **`helios-brief.fr.md`** : ce que HELIOS doit faire, fonction par fonction, avec le statut de chacune ; l'état de chaque équipement ; ce que les travaux de 2026 changent dans la conception ; la feuille de route révisée.

Pour découvrir le projet, lire dans cet ordre :

1. **`project-overview.fr.md`** : la fiche projet complète. Contexte, architecture, état d'avancement, roadmap, glossaire. Point d'entrée principal, autosuffisant.
2. **`embodied-ai-architecture.fr.md`** : le cadre conceptuel. Décrit HELIOS comme une architecture d'IA incarnée multi-niveau. C'est la contribution intellectuelle de fond du projet.
3. **`isimgraph-v2-notes.fr.md`** : le design technique du framework de simulation ISimGraph v2 sur lequel HELIOS est construit. Stratégie solveur, outils spectraux, roadmap en 13 sprints, glossaire de tous les acronymes.
4. **`agent-manifest-v1.fr.md`** : la spec exhaustive des 28 agents distribués (inputs, outputs, rôle, criticité par nœud).
5. **`sim-framework-api-v2.draft.fr.md`** : le second jet de l'API du framework, dont dépendent les nœuds de procédé à venir.

Pour la production du site web :

- **`website-brief.fr.md`** : brief de design (personas, ton, direction visuelle, architecture des pages).
- **`website-copy.fr-en.md`** : contenu rédigé des 6 pages en français et anglais.
- **`website-visuals-specs.fr.md`** : specs des visuels à produire.

Ces trois documents datent de mai 2026. Ils décrivent la conception au présent et ne portent pas encore l'état d'avancement ci-dessus : les relire à sa lumière avant toute publication.

## Dépendances externes

Ce répertoire est autonome pour la documentation HELIOS. Quelques documents de contexte restent dans le repo SpikyPanda et ne sont pas inclus ici :

- `world-models-and-regulation` : distinction dynamics model vs world model, leçons du démo CO2 MPC.
- `from-single-loop-to-coupled-systems` : positionnement SpikyPanda sur les systèmes couplés.
- `graph-runtime-architecture` : référence du compute layer CyanMycelium (ComputeGraph, pipeline ONNX, quantization).

Ces documents sont cités là où ils sont pertinents. Ils ne sont pas nécessaires pour comprendre HELIOS, ils en éclairent le contexte technique.

## Statut

Projet en phase de conception, avec les premiers éléments implémentés listés dans la section « État au 11 novembre 2026 ». L'implémentation de la boucle complète suit la roadmap en 13 sprints décrite dans `isimgraph-v2-notes.fr.md`.

## Licences

Chaque brique a la sienne.

| Brique | Licence |
|---|---|
| Documentation HELIOS de ce répertoire | Apache 2.0 |
| SpikyPanda (paquets `@spiky-panda`, dont `@spiky-panda/plugin-helios`) | Business Source License 1.1 depuis le 20 septembre 2026. Elle autorise l'évaluation, la recherche et l'enseignement ; un autre usage en production demande une licence commerciale. Elle devient Apache 2.0 le 16 septembre 2030. Voir `LICENSE` à la racine du dépôt. |
| CyanMycelium | MIT, d'après son README |
| MCP broker et mcp-core (`@cyanmycelium`) | Apache 2.0 |
| Démonstration `co2-scrubber-governed-agent` | Apache 2.0 |
