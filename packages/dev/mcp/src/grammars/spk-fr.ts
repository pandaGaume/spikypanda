// Generated from ../../grammars/spk-fr.json. The grammar parity test verifies this bundled mirror.
export default {
    tools: {
        plugin_list: {
            description:
                "Résume le catalogue du studio par catégorie de nœuds. Les catégories donnent une indication de provenance ; le registre n’enregistre pas quel plugin a fourni chaque type.",
        },
        plugin_load: {
            description:
                "Charge et active un bundle de plugin dans le studio via le chargeur de l’hôte. Restitue les plugins activés ou manquants, les types ajoutés et leur nombre. Un bundle chargé peut n’ajouter aucun type ; vérifier addedCount.",
            properties: {
                url: "URL du bundle, relative à la page du studio ou absolue. Le chargement dépend des politiques d’origine de la page et du serveur.",
                globalName: "Variable globale UMD exportée par le bundle, par exemple SpkPluginPhysics.",
                id: "Identifiant transmis à activate ; globalName par défaut.",
            },
        },
        registry_list_nodes: {
            description:
                "Liste les types de nœuds enregistrés, avec ports, unités déclarées, nature flux ou signal, signatures, standards et chemins de documentation résolus. Il s’agit du registre de l’hôte courant, pas des paquets installés.",
            properties: {
                locale: "Langue de documentation, par exemple fr ou en ; repli sur l’anglais. docLocales indique les langues disponibles.",
            },
        },
        registry_search: {
            description:
                "Recherche les signatures enregistrées par grandeurs et unités de sortie, capacités ou texte décrivant leur rôle. Restitue les correspondances classées et le nombre de types portant une signature ; un type sans signature ne permet pas une correspondance sémantique.",
            properties: {
                requiredOutputs: "Sorties recherchées sous la forme { quantity, unit? }. Les grandeurs et unités suivent le vocabulaire du registre.",
                "requiredOutputs.quantity": "Grandeur à produire, par exemple Concentration.",
                "requiredOutputs.unit": "Unité optionnelle du vocabulaire des signatures, par exemple ppm.",
                capabilities: "Capacités déclarées par les signatures, par exemple prediction ou exchange.",
                text: "Mots recherchés dans le rôle de chaque type portant une signature.",
                limit: "Nombre maximal de correspondances ; 10 par défaut.",
            },
        },
        registry_describe_node: {
            description:
                "Décrit un type enregistré avec ses ports, unités déclarées, nature flux ou signal, signature et chemins de documentation. Consulter ce contrat avant de l’instancier ou de le câbler.",
            properties: {
                type: "Identifiant exact du type de nœud issu de registry_list_nodes ou registry_search.",
                locale: "Langue de documentation, par exemple fr ou en ; repli sur l’anglais. docLocales indique les langues disponibles.",
            },
        },
        registry_thing_model: {
            description:
                "Construit le Thing Model W3C WoT d’un type enregistré, à partir de ses propriétés déclarées, unités UCUM, annotations QUDT disponibles et liens de ports. Il décrit un type sans adresses d’instance ni formulaires.",
            properties: {
                type: "Identifiant exact du type de nœud issu de registry_list_nodes ou registry_search.",
                locale: "Langue de documentation, par exemple fr ou en ; repli sur l’anglais. docLocales indique les langues disponibles.",
            },
        },
        graph_describe: {
            description:
                "Restitue le graphe affiché dans le studio, au format sérialisé de l’éditeur, avec ses métadonnées (name, displayName, description, grammaires MCP) s’il en a, identifiants, types, disposition et connexions. Y relever les identifiants avant d’adresser les instances.",
            properties: {
                locale: "Code de langue, comme fr ou fr-CA. S’il est donné, le résultat contient aussi grammar : la grammaire MCP du graphe pour cette langue (le code exact, puis la langue sans la région, puis la grammaire par défaut).",
            },
        },
        graph_load: {
            description:
                "Remplace le graphe du studio par un document sérialisé. Refuse les types de nœuds manquants ; charger leur plugin au préalable. Un chargement réussi supprime toutes les captures armées. Le graphe affiché est modifié.",
            properties: {
                graph: "Objet graphe de l’éditeur ou son texte JSON. graph_save le restitue dans le champ graph ; transmettre ce champ, pas l’enveloppe complète du résultat.",
            },
        },
        graph_save: {
            description: "Sérialise le graphe courant du studio et le restitue dans le champ graph, utilisable par graph_load. Aucun fichier n’est enregistré sur disque.",
        },
        graph_overview: {
            description:
                "Restitue ce qu’est le graphe affiché, en une lecture : ses métadonnées et sa grammaire MCP pour la langue (lire ses instructions en premier), puis chaque nœud avec le rôle de son type et ses propres métadonnées, puis les liens. Ni positions ni valeurs de propriétés ; pour celles-ci, utiliser graph_describe et node_describe.",
            properties: {
                locale: "Code de langue, comme fr ou fr-CA, qui sert à choisir chaque grammaire (le code exact, puis la langue sans la région, puis la grammaire par défaut). Par défaut : la grammaire par défaut.",
            },
        },
        graph_set_metadata: {
            description:
                "Modifie les métadonnées du graphe affiché, ou d’un nœud avec nodeId : son nom, son libellé, sa description, sa grammaire MCP et ses traductions. Chaque champ donné remplace ce champ en entier ; null le supprime ; les champs absents sont conservés. Les métadonnées sont enregistrées avec le graphe. Renvoie les métadonnées après la modification.",
            properties: {
                nodeId: "Identifiant de nœud, tiré de graph_describe. S’il est absent : les métadonnées du graphe lui-même.",
                name: "Identifiant stable : sans espace, jamais traduit.",
                displayName: "Libellé lisible.",
                description: "Résumé lisible.",
                grammar: "Grammaire MCP dans la langue du document : { description, instructions }, deux textes. description dit ce que fait le graphe ; instructions dit comment le piloter.",
                "grammar.description": "Ce que fait le graphe, pour un client qui choisit parmi plusieurs graphes.",
                "grammar.instructions": "Comment piloter le graphe, pour un client qui l’a choisi.",
                grammars: "Traductions de la grammaire par code de langue (fr, fr-CA), chacune { description, instructions }. Une traduction remplace grammar en entier pour sa langue.",
                extensions: "Ajouts libres, sous des clés préfixées.",
            },
        },
        graph_export_svg: {
            description:
                "Rendre le graphe visible en document SVG, avec la position des nœuds prise sur le canevas, ou en PNG rendu à partir de ce SVG. Les options limitent les ports aux ports reliés ou les masquent, réduisent le graphe à une liste de nœuds, changent la forme des liens, le thème et la taille du texte, ou rangent les boîtes en colonnes compactes. Renvoie la largeur, la hauteur, le nombre de nœuds et de liens, puis le texte SVG ou une image PNG.",
            properties: {
                format: "svg renvoie le document en texte ; png renvoie une image. svg par défaut.",
                skin: "Nom du thème, par exemple light, dark ou helios. Par défaut, le thème affiché.",
                ports: "Ports à dessiner : all, connected ou none. Avec none, les liens arrivent sur les côtés des boîtes. all par défaut.",
                portLabels: "Écrire le nom des ports. true par défaut.",
                nodeIds: "Seulement ces nœuds, lus dans graph_describe, et les liens entre eux. Par défaut, tous les nœuds.",
                links: "Forme des liens : bezier, orthogonal ou straight. bezier par défaut, comme sur le canevas.",
                background: "Peindre le fond du thème. true par défaut ; false donne une image transparente.",
                fontScale: "Facteur de taille du texte, de 0,5 à 3. 1 par défaut. Une grande valeur peut faire se chevaucher les boîtes.",
                linkWidth: "Épaisseur des liens en pixels, de 0,5 à 8. 2 par défaut.",
                padding: "Marge autour du dessin en pixels, de 0 à 400. 40 par défaut.",
                scale: "Rapport de pixels du PNG, de 1 à 4. 2 par défaut. Ignoré pour svg.",
                layout: "canvas garde les positions à l’écran ; compact range les boîtes en colonnes selon la profondeur des liens, pour une page plus étroite que le canevas. Le canevas n’est pas modifié. canvas par défaut.",
                columnGap: "Disposition compacte : écart entre colonnes en pixels, de 0 à 600.",
                rowGap: "Disposition compacte : écart entre les boîtes d’une colonne en pixels, de 0 à 400.",
            },
        },
        graph_add_node: {
            description:
                "Instancie un type enregistré dans le graphe affiché, avec les ports et les données d’exécution fournis par sa factory. Restitue l’identifiant de la nouvelle instance et la description de ses propriétés.",
            properties: {
                type: "Identifiant exact du type de nœud issu de registry_list_nodes ou registry_search.",
                x: "Coordonnée x dans l’éditeur ; disposition uniquement, 100 par défaut.",
                y: "Coordonnée y dans l’éditeur ; disposition uniquement, 100 par défaut.",
            },
        },
        graph_connect: {
            description:
                "Relie un port de sortie à un port d’entrée du graphe affiché. Les noms de ports proviennent de node_list_ports. L’éditeur résout le type de lien et sa compatibilité ; un nœud, un port ou un lien invalide est refusé.",
            properties: {
                from: "Source { nodeId, port }, désignant une sortie.",
                "from.nodeId": "Identifiant issu de graph_describe ; utiliser cet identifiant, pas le libellé affiché.",
                "from.port": "Nom exact du port de sortie issu de node_list_ports.",
                to: "Destination { nodeId, port }, désignant une entrée.",
                "to.nodeId": "Identifiant issu de graph_describe ; utiliser cet identifiant, pas le libellé affiché.",
                "to.port": "Nom exact du port d’entrée issu de node_list_ports.",
            },
        },
        graph_configure: {
            description:
                "Configure plusieurs nœuds en un appel. Valide tous les identifiants, noms de propriétés et droits d’écriture avant modification. Si un setter échoue, restaure les valeurs configurées lorsque possible et rapporte l’échec. Les effets des setters hors de ces valeurs ne sont pas transactionnels. Lire les propriétés restituées pour connaître les valeurs acceptées ou transformées.",
            properties: {
                nodes: "Liste non vide de { nodeId, properties: { clé: valeur } }.",
                "nodes.nodeId": "Identifiant issu de graph_describe ; utiliser cet identifiant, pas le libellé affiché.",
                "nodes.properties":
                    "Clés et valeurs demandées, dans les unités déclarées par le nœud. Les setters peuvent borner ou transformer les valeurs ; lire les propriétés restituées.",
            },
        },
        sweep_run: {
            description:
                "Exécute successivement les configurations sur la session courante du studio. Pour chaque cellule, configure les nœuds, avance settleSteps sans enregistrer, puis capture captureSteps. L’état et le temps de simulation sont conservés entre cellules ; aucune réinitialisation indépendante n’est effectuée. Les captures existantes sont supprimées. L’appel est synchrone et restitue les fenêtres complètes sans décimation ; limiter les lots pour maîtriser la durée et la taille de réponse.",
            properties: {
                cells: "Liste ordonnée non vide de { label?, nodes: [{ nodeId, properties }] }. L’ordre peut agir sur le résultat si un état résiduel persiste.",
                "cells.label": "Libellé optionnel restitué dans le résultat.",
                "cells.nodes": "Configurations des nœuds de cette cellule, selon le contrat de graph_configure.",
                "cells.nodes.nodeId": "Identifiant issu de graph_describe ; utiliser cet identifiant, pas le libellé affiché.",
                "cells.nodes.properties":
                    "Clés et valeurs demandées, dans les unités déclarées par le nœud. Les setters peuvent borner ou transformer les valeurs ; lire les propriétés restituées.",
                signals: "Propriétés numériques enregistrées dans chaque cellule, sous la forme { nodeId, property }.",
                "signals.nodeId": "Identifiant issu de graph_describe ; utiliser cet identifiant, pas le libellé affiché.",
                "signals.property": "Clé d’une propriété numérique issue de node_describe. Un nom de port sans propriété correspondante ne peut pas être capturé.",
                dt: "Durée positive d’un pas en secondes de simulation ; respecter les cadences d’intégration et d’acquisition prévues.",
                settleSteps: "Nombre de pas de stabilisation par cellule, positif ou nul ; 0 par défaut. Aucun échantillon n’est enregistré durant cette phase.",
                captureSteps:
                    "Nombre entier strictement positif de pas enregistrés par cellule. Prévoir une fenêtre suffisante, de préférence des périodes de rotation entières pour l’analyse synchrone.",
            },
        },
        node_describe: {
            description:
                "Décrit un nœud affiché : identifiant, type, ports et propriétés avec valeurs courantes, types d’édition, unités déclarées et droits d’écriture. propertySource distingue les métadonnées déclarées de la réflexion. Les objets vivants peuvent être résumés par une indication de type.",
            properties: {
                nodeId: "Identifiant issu de graph_describe ; utiliser cet identifiant, pas le libellé affiché.",
            },
        },
        node_thing_description: {
            description:
                "Construit la Thing Description W3C WoT 1.1 d’un nœud vivant. Inclut les propriétés déclarées, la lecture seule, les bornes, les unités UCUM et les annotations QUDT disponibles, avec des formulaires pointant vers son URI de ressource.",
            properties: {
                nodeId: "Identifiant issu de graph_describe ; utiliser cet identifiant, pas le libellé affiché.",
            },
        },
        node_list_ports: {
            description: "Liste les noms exacts des ports d’entrée et de sortie d’un nœud affiché. Pour trouver les propriétés numériques capturables, consulter node_describe.",
            properties: {
                nodeId: "Identifiant issu de graph_describe ; utiliser cet identifiant, pas le libellé affiché.",
            },
        },
        node_get_property: {
            description:
                "Lit une propriété avec sa valeur courante, son type déclaré, son unité et son droit d’écriture. Les propriétés et les ports de sortie sont des contrats distincts.",
            properties: {
                nodeId: "Identifiant issu de graph_describe ; utiliser cet identifiant, pas le libellé affiché.",
                key: "Clé issue de node_describe ; respecter son type d’édition, son unité déclarée et son caractère modifiable.",
            },
        },
        node_set_property: {
            description:
                "Écrit une propriété modifiable via le setter du nœud. La gravité, l’orientation et la sévérité des défauts se règlent comme des propriétés de nœuds. Restitue les propriétés après écriture ; le setter peut transformer la valeur demandée.",
            properties: {
                nodeId: "Identifiant issu de graph_describe ; utiliser cet identifiant, pas le libellé affiché.",
                key: "Clé issue de node_describe ; respecter son type d’édition, son unité déclarée et son caractère modifiable.",
                value: "Valeur demandée obligatoire, conforme au type d’édition et à l’unité déclarée de la propriété.",
            },
        },
        node_set_properties: {
            description:
                "Configure plusieurs propriétés d’un nœud après validation de leurs noms et droits d’écriture. Rapporte les échecs des setters et tente de restaurer les valeurs configurées. Les effets des setters hors de ces valeurs ne sont pas transactionnels ; lire les propriétés restituées.",
            properties: {
                nodeId: "Identifiant issu de graph_describe ; utiliser cet identifiant, pas le libellé affiché.",
                properties:
                    "Clés et valeurs demandées, dans les unités déclarées par le nœud. Les setters peuvent borner ou transformer les valeurs ; lire les propriétés restituées.",
            },
        },
        sim_status: {
            description:
                "Restitue l’état du runner affiché, hasSession, le temps de simulation t en secondes, tickIndex et simRate en hertz lorsqu’une session existe. Un runner à l’arrêt n’a normalement aucune session.",
        },
        sim_run: {
            description:
                "Avance le runner affiché d’un nombre explicite de pas et échantillonne les captures armées après chaque pas. Met Play en pause et crée une session à t=0 si nécessaire. Les appels suivants poursuivent la même session. L’exécution est synchrone, sans plafond de pas ou d’échantillons au niveau de cet outil ; limiter les appels et choisir un pas adapté au modèle. Rapporte l’arrêt de progression de la session.",
            properties: {
                steps: "Nombre entier strictement positif de pas. La durée simulée demandée vaut steps multiplié par dt.",
                dt: "Durée strictement positive d’un pas en secondes de simulation. Les captures contiennent un échantillon par pas demandé ; les sous-pas internes ne sont pas capturés séparément.",
            },
        },
        sim_reset: {
            description:
                "Arrête le runner affiché et détruit sa session. Le prochain sim_run crée automatiquement une nouvelle session. Les captures armées et leurs échantillons existants sont conservés ; les réarmer ou les effacer avant un nouvel enregistrement indépendant.",
        },
        capture_arm: {
            description:
                "Arme des propriétés numériques pour les échantillonner pendant les pas des prochains sim_run. Réarmer un nom existant remplace sa fenêtre. Les valeurs se lisent par capture_read ou la ressource de capture. Les pas de Play et les sous-pas internes du solveur ne sont pas enregistrés. La mémoire croît avec les échantillons ; aucune décimation automatique ni export fichier n’est effectué.",
            properties: {
                captureId: "Nom de capture ; default par défaut. Réutiliser un nom remplace sa fenêtre.",
                signals: "Liste non vide de propriétés numériques sous la forme { nodeId, property }. Consulter node_describe au préalable.",
                "signals.nodeId": "Identifiant issu de graph_describe ; utiliser cet identifiant, pas le libellé affiché.",
                "signals.property": "Clé d’une propriété numérique issue de node_describe. Un nom de port sans propriété correspondante ne peut pas être capturé.",
            },
        },
        capture_read: {
            description:
                "Restitue la fenêtre complète avec les horodatages t en secondes de simulation et une série par signal, alignées par index. Les échantillons absents ou non numériques conservent leur position : NaN en mémoire, null après sérialisation JSON. Aucune décimation ni pagination n’est appliquée.",
            properties: {
                captureId: "Nom de capture ; default par défaut. Réutiliser un nom remplace sa fenêtre.",
            },
        },
        capture_clear: {
            description: "Supprime une capture et arrête son enregistrement. Les autres captures et la session de simulation courante sont conservées.",
            properties: {
                captureId: "Nom de capture ; default par défaut. Réutiliser un nom remplace sa fenêtre.",
            },
        },
        document_validate: {
            description:
                "Vérifie une spécification de document sur le registre courant, sans instancier de session. Restitue ok et les problèmes de structure ou d’unités déclarées. Une structure valide ne prouve ni la stabilité numérique ni la précision physique du modèle.",
            properties: {
                spec: "Spécification de document { nodes, connections }. Elle construit un document à partir de types enregistrés.",
                "spec.nodes": "Spécifications de nœuds avec identifiants uniques et typeId enregistrés.",
                "spec.nodes.id": "Identifiant unique dans ce document, réutilisé par les connexions, réglages et sondes.",
                "spec.nodes.typeId": "Identifiant exact du type de nœud issu de registry_list_nodes ou registry_search.",
                "spec.nodes.params": "Propriétés initiales appliquées via les setters, dans les unités déclarées par le nœud.",
                "spec.nodes.label": "Libellé affiché optionnel ; l’adressage utilise toujours id.",
                "spec.nodes.x": "Coordonnée x optionnelle ; disposition uniquement. Les positions absentes reçoivent une disposition automatique en grille.",
                "spec.nodes.y": "Coordonnée y optionnelle ; disposition uniquement. Les positions absentes reçoivent une disposition automatique en grille.",
                "spec.connections": "Connexions entre identifiants de nœuds et noms de ports exacts.",
                "spec.connections.from": "Sortie source sous la forme [nodeId, portName] ou { node: nodeId, port: portName }.",
                "spec.connections.to": "Entrée destination sous la forme [nodeId, portName] ou { node: nodeId, port: portName }.",
            },
        },
        document_build: {
            description:
                "Construit et sérialise un document via le registre, en appliquant les paramètres initiaux par les setters. Restitue son sha256 et les identifiants. Avec name, le conserve pour les appels runtime suivants ; sinon restitue son texte JSON. Le stockage par défaut est en mémoire et cet appel ne remplace pas le graphe du studio.",
            properties: {
                spec: "Spécification de document { nodes, connections }. Elle construit un document à partir de types enregistrés.",
                "spec.nodes": "Spécifications de nœuds avec identifiants uniques et typeId enregistrés.",
                "spec.nodes.id": "Identifiant unique dans ce document, réutilisé par les connexions, réglages et sondes.",
                "spec.nodes.typeId": "Identifiant exact du type de nœud issu de registry_list_nodes ou registry_search.",
                "spec.nodes.params": "Propriétés initiales appliquées via les setters, dans les unités déclarées par le nœud.",
                "spec.nodes.label": "Libellé affiché optionnel ; l’adressage utilise toujours id.",
                "spec.nodes.x": "Coordonnée x optionnelle ; disposition uniquement. Les positions absentes reçoivent une disposition automatique en grille.",
                "spec.nodes.y": "Coordonnée y optionnelle ; disposition uniquement. Les positions absentes reçoivent une disposition automatique en grille.",
                "spec.connections": "Connexions entre identifiants de nœuds et noms de ports exacts.",
                "spec.connections.from": "Sortie source sous la forme [nodeId, portName] ou { node: nodeId, port: portName }.",
                "spec.connections.to": "Entrée destination sous la forme [nodeId, portName] ou { node: nodeId, port: portName }.",
                name: "Clé de stockage optionnelle ; une clé existante est remplacée. Sans clé, le JSON du document est restitué.",
            },
        },
        document_instantiate: {
            description:
                "Instancie un document dans une nouvelle session runtime sans l’exécuter. Fournir name ou document. Restitue les types manquants, connexions ignorées, nœuds instanciés, sceneBound et le sha256 ; examiner ces champs avant l’exécution.",
            properties: {
                name: "Nom d’un document stocké. Lorsqu’il est non vide, il est prioritaire sur document.",
                document: "Document .spikypanda sérialisé sous forme de texte JSON ou d’objet, utilisé en l’absence de name.",
            },
        },
        session_run: {
            description:
                "Exécute un document dans une nouvelle session runtime à partir de t=0, indépendamment du runner affiché. Applique les réglages avant réinitialisation de la session. Le nombre de pas vaut round(duration/dt), plafonné à 2000000 par défaut. Conserve au plus 4096 échantillons par sonde par défaut en augmentant automatiquement sampleEvery ; cette sélection par pas ne comporte pas de filtre anti-repliement. Restitue le pas effectif, les séries, les valeurs première/dernière/minimale/maximale des échantillons conservés, la durée de calcul en ms et le sha256. L’hôte peut fixer d’autres limites.",
            properties: {
                name: "Nom d’un document stocké. Lorsqu’il est non vide, il est prioritaire sur document.",
                document: "Document .spikypanda sérialisé sous forme de texte JSON ou d’objet, utilisé en l’absence de name.",
                dt: "Durée strictement positive d’un pas en secondes de session.",
                duration: "Durée positive ou nulle en secondes de session. Le nombre de pas vaut round(duration/dt) ; le dernier instant exécuté vaut (ticks-1)*dt.",
                probes: "Liste non vide de propriétés numériques sous la forme { node, property }. Un nom de port seul n’est pas une sonde.",
                "probes.node": "Identifiant du nœud dans le document.",
                "probes.property": "Nom de la propriété numérique lue après chaque pas conservé.",
                sampleEvery:
                    "Pas d’échantillonnage demandé, au moins 1, arrondi à un entier ; 1 par défaut, augmenté si nécessaire par la limite d’échantillons. La cadence effective vaut 1/(dt*sampleEvery).",
                settings: "Écritures optionnelles avant réinitialisation de session, sous la forme { node, property, value } ; respecter les unités déclarées.",
                "settings.node": "Identifiant du nœud dans le document.",
                "settings.property": "Clé de propriété modifiable ; les conditions initiales prennent effet lors de la réinitialisation.",
                "settings.value": "Valeur demandée dans l’unité déclarée par le nœud.",
            },
        },
        widget_list: {
            description:
                "Lister les tuiles de widgets du tableau de bord du studio : id du nœud, libellé, type de widget et taille à l’écran en pixels CSS. Seuls les nœuds placés en tuile peuvent être rendus par widget_snapshot.",
        },
        widget_snapshot: {
            description:
                "Rendre des tuiles du tableau de bord en PNG telles qu’elles sont dessinées, avec l’en-tête, les axes et la légende. Chaque tuile est d’abord redessinée à partir de la session courante ; lancer la simulation avant. Renvoie une liste JSON des tuiles, puis une image par tuile dans le même ordre. Une tuile en échec est listée dans failed ; la méthode canvas signifie que les parties HTML manquent.",
            properties: {
                nodeIds: "Ids des nœuds des tuiles à rendre, lus dans widget_list. Omettre pour toutes les tuiles.",
                scale: "Rapport de pixels du PNG, de 1 à 4. 2 par défaut.",
            },
        },
    },
    resources: {
        "spk://plugins": {
            title: "Catégories du catalogue",
            description: "Nombre de nœuds enregistrés par catégorie dans le studio ; la catégorie donne une indication de provenance.",
        },
        "spk://registry": {
            title: "Catalogue des nœuds",
            description: "Registre de l’hôte courant avec identifiants, ports, unités déclarées, signatures et chemins de documentation.",
        },
        "spk://graph": {
            title: "Graphe du studio",
            description: "Graphe sérialisé actuellement affiché dans le studio.",
        },
        "spk://graph/overview": {
            title: "Vue d’ensemble du graphe du studio",
            description: "Ce qu’est le graphe, pour un agent : les métadonnées et la grammaire du graphe, le rôle et les métadonnées de chaque nœud, et les liens. Ni disposition ni valeurs.",
        },
        "spk://graph/state": {
            title: "État de simulation du studio",
            description: "État du runner, présence d’une session, temps simulé en secondes, index de pas et cadence en hertz.",
        },
        "spk://documents": {
            title: "Documents stockés",
            description: "Noms des documents conservés par cet hôte runtime. Le stockage par défaut est en mémoire.",
        },
        "spk://events": {
            title: "Événements du runtime",
            description: "Journal ordonné de l’hôte avec curseur de séquence et nombre cumulé d’évictions. La production des événements dépend de l’hôte.",
        },
    },
    templates: {
        "spk://graph/node/{nodeId}": {
            title: "Propriétés d’un nœud du graphe",
            description: "Description courante d’un nœud vivant. Encoder nodeId comme un composant de chemin URI.",
        },
        "spk://capture/{captureId}": {
            title: "Capture enregistrée",
            description: "Fenêtre complète avec temps et séries alignés. Encoder captureId comme un composant de chemin URI. Les valeurs JSON non finies valent null.",
        },
        "spk://events{?since}": {
            title: "Événements après un curseur",
            description: "Lit les événements après la séquence since. Comparer seq et dropped pour repérer les redémarrages ou évictions.",
        },
    },
};
