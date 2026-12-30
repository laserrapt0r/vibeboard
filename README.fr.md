# vibeboard

[English](README.md) · [Deutsch](README.de.md) · [Español](README.es.md) · **Français**

Un tableau blanc collaboratif en ligne, auto-hébergé. Plusieurs personnes travaillent en même temps sur un canevas
infini : avec des notes, des formes, des connecteurs, des cartes mentales, des commentaires, des votes et plus
de 75 modèles pour des ateliers, des rétrospectives, le travail stratégique, le développement logiciel, la gestion de
projet et la gestion des services informatiques. Pour les équipes de développement, il y a des blocs de code, des
diagrammes à partir d'un texte (syntaxe Mermaid ou PlantUML), des sessions d'estimation et un import de cartes depuis des exports
Jira ou Excel. Pour le travail en équipe, il y a des notifications pour les @mentions, un historique d'activité, des
droits d'animation, des équipes et des dossiers, des liens invités limités dans le temps et des visites guidées
enregistrées. S'y ajoutent des comptes utilisateurs avec confirmation par e-mail et connexion à deux facteurs
facultative, des droits par tableau et une interface d'administration. Les données sont stockées dans PostgreSQL.

- Fonctionne entièrement sur votre propre serveur : pas de CDN, pas de suivi, pas de dépendance obligatoire à des services externes.
- Les fichiers téléversés sont analysés avec ClamAV pour détecter les logiciels malveillants.
- Mises à jour automatiques avec sauvegarde : les nouvelles versions mettent elles-mêmes la base de données à jour au démarrage.
- Toutes les fonctionnalités sont documentées sous forme d'exigences : [docs/anforderungen](docs/anforderungen/README.md) (les documents d'exigences sont en allemand).
- Frontend en JavaScript et SVG purs, sans étape de compilation.
- Backend en Node.js avec peu de dépendances (`pg`, `nodemailer`, `uqr`, `pdfjs-dist`, `ldapts`, `@node-saml/node-saml`, en option `kerberos`).
- Interface en anglais, allemand, espagnol et français : la langue suit le navigateur, l'anglais est la langue par défaut.

![Collaboration en temps réel : pointeurs de souris avec noms, sélection d'une autre personne et chat du curseur](docs/screenshots/zusammenarbeit.png)

---

## Captures d'écran

| | |
|---|---|
| ![Aperçu des tableaux avec « Mes tâches »](docs/screenshots/uebersicht.png) | ![Planification de sprint avec panneau des tâches et session d'estimation](docs/screenshots/sprint-schaetzrunde.png) |
| **Aperçu :** tableaux personnels et partagés, « Mes tâches » sur tous les tableaux | **Planification de sprint :** cartes avec priorité et story points, panneau des tâches, session d'estimation avec cartes masquées |
| ![Diagramme d'architecture avec connecteur courbe et points d'inflexion](docs/screenshots/architektur-verbinder.png) | ![Boîte de dialogue « Diagramme à partir d'un texte » avec aperçu en direct](docs/screenshots/diagramm-aus-text.png) |
| **Connecteurs :** ancrage libre, courbes, points d'inflexion, extrémités de ligne | **Diagramme à partir d'un texte :** la syntaxe Mermaid ou PlantUML devient des formes modifiables |
| ![Conception d'API avec tableau et bloc de code](docs/screenshots/api-design-code.png) | ![Modèle Post-mortem d'incident](docs/screenshots/incident-postmortem.png) |
| **Développement logiciel :** tableaux et blocs de code avec coloration syntaxique | **Gestion des services informatiques :** p. ex. post-mortem d'incident |
| ![Galerie de modèles, catégorie Gestion des services informatiques](docs/screenshots/vorlagen.png) | ![Administration avec métriques système](docs/screenshots/administration.png) |
| **Plus de 75 modèles** dans 12 catégories | **Administration :** aperçu avec CPU, mémoire, espace disque et plus encore |

Tous les contenus des captures d'écran sont des données d'exemple.

---

## Sommaire

- [Captures d'écran](#captures-décran)
- [Fonctionnalités](#fonctionnalités)
- [Modèles](#modèles)
- [Installation](#installation)
- [Configuration](#configuration)
- [Comptes et connexion](#comptes-et-connexion)
- [Droits sur les tableaux](#droits-sur-les-tableaux)
- [Administration](#administration)
- [Accessibilité](#accessibilité)
- [Langues](#langues)
- [Protection antivirus des téléversements](#protection-antivirus-des-téléversements)
- [Versions et mises à jour](#versions-et-mises-à-jour)
- [Journalisation](#journalisation)
- [Sécurité](#sécurité)
- [Stockage des données et confidentialité](#stockage-des-données-et-confidentialité)
- [Architecture](#architecture)
- [Licence](#licence)

---

## Fonctionnalités

### Canevas et navigation
- Canevas infini avec zoom de 1 % à 800 %
- Déplacement avec le bouton droit ou central de la souris, la barre d'espace, l'outil main ou le pavé tactile ; la molette zoome ; zoom par pincement sur les appareils tactiles
- Mini-carte, « Tout afficher », niveaux de zoom fixes
- Grille de points, magnétisme de la grille, repères intelligents lors du déplacement
- Apparence claire, sombre ou automatique (selon le système), enregistrée dans le profil ; l'affichage est mémorisé par tableau
- **Vue de départ :** Les personnes qui modifient le tableau définissent où il s’ouvre la première fois : sur la section actuelle ou sur un cadre.
- **Calques :** Classez le contenu dans des calques nommés, ordonnez-les et verrouillez-les pour tout le monde. Masquer un calque ne concerne que votre vue et ne protège pas l'accès ; les zones masquées sont là pour ça.

### Contenus
| Élément | Possibilités |
|---------|---------------|
| **Notes** | 16 couleurs, taille de police automatique, en option avec le nom de l'auteur ou de l'autrice |
| **Texte** | Police (standard, avec empattement, machine à écrire), taille de police, couleur, gras, italique, alignement, arrière-plan ; gras, italique, souligné, barré, couleur et surligneur aussi pour des mots isolés ; liens sur des mots isolés, collage avec mise en forme |
| **Formes** | 169 formes en douze packs : formes de base, organigramme selon ISO 5807, BPMN (événements par type, tâches, passerelles, pool, couloir), UML (classe, interface, objet, ligne de vie, fragment, etc.), ERD, flux de données, chaîne de valeur, architecture, réseau et centre de données (routeur, switch, pare-feu, répartiteur de charge, point d'accès, internet, serveur, baie de serveurs, système de stockage, PC, smartphone), logiciel et informatique, plateforme de conteneurs (pod, deployment, service, ingress, node, ConfigMap, secret, volume), wireframe (fenêtre, téléphone, bouton, champ de saisie, onglets, tableau, etc.) – toutes des dessins originaux, avec remplissage, bordure, type de trait et texte |
| **Connecteurs** | droits, coudés ou courbes ; s'ancrent à n'importe quel endroit du contour (ou automatiquement) ; tirer sur la ligne la courbe, les points d'inflexion peuvent être insérés, déplacés et supprimés ; étiquette déplaçable ; 9 extrémités de ligne (flèche, losange, cercle, patte de corbeau, etc.), type de trait |
| **Connexion rapide** | Cliquer sur les points d'un élément sélectionné, ou les faire glisser, pour créer des éléments reliés |
| **Dessin libre** | Stylo, surligneur, gomme (traits entiers ou seulement la partie touchée) |
| **Cadres** | Zones ou diapositives avec formats (16:9, 4:3, A4, carré, smartphone) ; le contenu suit lors du déplacement |
| **Cartes** | Tâches avec description, responsable, date d'échéance, statut, priorité, story points, numéro de ticket, étiquettes, couleur et fichiers joints |
| **Blocs de code** | Code source avec coloration syntaxique pour 13 langages, numéros de ligne, thème clair ou sombre, bouton de copie |
| **Diagramme à partir d'un texte** | Saisir des organigrammes et des diagrammes de séquence, d'états, de classes et entité-association en syntaxe Mermaid, ou des diagrammes de séquence, de classes, d'activités, d'états, de composants et de cas d'utilisation dans une partie de la syntaxe PlantUML, les lignes ignorées étant indiquées, avec aperçu en direct ; il en résulte des formes et des connecteurs normaux et modifiables |
| **Tableaux** | Sélectionner des cellules et des plages ; copier et coller des cellules, aussi avec les tableurs ; par cellule gras, italique, souligné, barré, alignement, taille de police, couleur du texte et de la cellule ; insérer et supprimer des lignes/colonnes à n'importe quel endroit ; faire glisser les largeurs de colonne et les hauteurs de ligne ; utilisation au clavier comme dans un tableur ; colonnes en nombre, devise, pourcentage, barre de progression, date, sélection ou personne, avec totaux et cellules mises en évidence ; trier les lignes pour tous selon trois colonnes au plus ; filtrer, regrouper et trier rien que pour soi dans la vue du tableau de données, même en lecture seule |
| **Cartes mentales** | Sélectionner un nœud, puis **Tab** pour un nœud enfant et **Maj+Entrée** pour un nœud frère ; pendant la saisie, **Entrée** suffit |
| **Images** | par téléversement, glisser-déposer ou depuis le presse-papiers ; les grandes images sont réduites automatiquement |
| **Stickers** | Emojis comme éléments librement positionnables, et gommettes de couleur qui adhèrent à un élément et se comptent |
| **Cartes recto verso** | Notes avec un recto et un verso ; la carte se retourne pour tout le monde |
| **Liens** | Associer une URL à des éléments ou renvoyer vers un autre élément ou cadre du même tableau (un clic y mène, « Retour » ramène) |
| **Commentaires** | Fils de discussion n'importe où ou liés à un élément (ils le suivent), @mentions avec liste de suggestions et notification, statut « Terminé », attribution comme tâche (avec échéance), aperçu des commentaires avec le filtre « Attribué à moi », images jointes, suivi de certains fils ou de tous, réactions par émoji, étiquettes avec filtre, marquage des décisions et repli des fils, fils épinglés, messages vocaux (désactivés par défaut), @tous |

Coller du texte sur plusieurs lignes dans le tableau crée automatiquement une note par ligne.

### Édition
- Sélection multiple par cadre de sélection ou par clic avec Maj
- **Redimensionner :**
  - Les poignées latérales ne modifient que la largeur ou la hauteur, y compris pour les éléments plats comme les barres de Gantt.
  - Maj conserve les proportions, Alt redimensionne à partir du centre.
  - La taille s'affiche pendant le glissement.
- **Magnétisme :**
  - sur les bords, les centres et les lignes de tableau des autres éléments
  - sur une largeur/hauteur identique et sur des écarts identiques (avec repères de distance)
  - sur la grille (10–50 px au choix)
  - Maj déplace uniquement à l'horizontale ou à la verticale.
- **Valeurs exactes :** saisir X, Y, largeur et hauteur, y compris pour plusieurs éléments à la fois.
- **Sélection multiple :**
  - Aligner (à gauche, au centre, à droite, en haut, en bas), répartir uniformément, juxtaposer sans espace ou avec un
    écart fixe, disposer en grille.
  - Même largeur, hauteur ou taille ; copier et appliquer la taille ; aligner sur la grille.
- **Duplication intelligente :** Ctrl+D répète le dernier décalage utilisé.
- Classer les notes en groupes par couleur, étiquette ou auteur
- **Ponts aux croisements :** en option, les connecteurs qui se croisent s'enjambent par un petit arc.
- **Distinguer les notes sans la couleur :** en option, chaque note porte un symbole de sa couleur.
- **Panneau « Toutes les formes » :** cherchez une forme par nom ou synonyme, même avec une faute de frappe, accédez directement à une catégorie depuis la recherche, glissez la forme sur le tableau et choisissez vos packs dans « Gérer les formes ». L'administration décide quels packs sont disponibles.
- **Icônes générales :** environ 4 800 icônes au trait de [Tabler Icons](https://tabler.io/icons) (MIT), sous forme de pack dans le panneau, classées par groupes : flèches et navigation, communication, personnes, fichiers, météo, etc. La recherche trouve formes et icônes ensemble, en allemand et en anglais, et aussi en espagnol et en français pour les motifs courants. Les icônes ont une couleur et une épaisseur de trait et une légende, et les connecteurs s'y accrochent. Les données ne se chargent qu'au besoin : les tableaux normaux ne démarrent pas plus lentement.
- **Symboles informatiques et techniques :** Kubernetes (le jeu officiel, Apache-2.0), Affinity (plus de 550 symboles réseau d’ecceman, domaine public, en neuf styles), Red Hat (550 symboles informatiques, CC BY 4.0), Cisco (289 icônes réseau, libres d’utilisation sans modification), environ 1 700 symboles informatiques d’IBM Carbon (Apache-2.0) pour l’IA et l’apprentissage automatique, le cloud, les données, la sécurité, le développement, les appareils, les fichiers, la finance et les commandes d’interface, ainsi que des symboles électriques selon la CEI 60617 et de génie des procédés selon l’ISO 10628 dessinés pour vibeboard (pompes, réservoirs, échangeurs de chaleur, robinetterie, instrumentation). Les symboles électriques et de procédés gardent leur taille et les connecteurs s’accrochent à leurs bornes.
- **Packs de formes personnalisés :** l’administration importe des gabarits Visio (`.vssx`, `.vss`), des fichiers SVG ou une archive ZIP, par exemple les téléchargements officiels d’icônes d’AWS, d’Azure ou de Google Cloud. vibeboard reconnaît leur structure, conserve groupes et noms, nettoie chaque fichier sur le serveur et met le pack à disposition de tous. Un aperçu montre chaque symbole avant l’enregistrement, pour le choisir et l’adapter, et détecte les doublons. vibeboard ne fournit pas ces icônes de fabricants ; leur utilisation relève des conditions du fabricant.
- Travailler vite : Tab en tapant ajoute la note ou forme suivante à côté, un double-clic garde un outil actif et le menu des formes montre celles récemment utilisées. Dans les modèles, les libellés se modifient directement et les fonds restent verrouillés ; les modèles de rétro et de brainstorming proposent leur déroulé ou minuteur. Glisser une carte dans une colonne Kanban définit son statut, et un cadre peut être supprimé avec son contenu.
- Palette de commandes (Ctrl+K) pour les commandes, réglages, cadres, modèles, contenus du tableau et autres tableaux par nom ou contenu ; reproduction du format (menu « Plus » de la barre contextuelle, Ctrl+Alt+C/V).
- Formules dans les tableaux : `=SOMME(B2:B5)`, `=B2*C2` et plus ; un clic sur une cellule insère sa référence, Σ calcule sur les cellules sélectionnées.
- **Épingler au bord de l’écran :** les éléments choisis restent visibles en miniature pendant les déplacements ; un clic mène à l’original. Uniquement pour toi, dans ce navigateur
- **Plan :** les cadres dans des cadres apparaissent comme sous-sections dans le panneau des cadres, avec recherche, filtre et sélection multiple
- Orientation : un tableau vide propose comment démarrer, le panneau des cadres affiche titres et vues enregistrées (Alt+1–9), et le filtre couvre aussi le statut des cartes. Les grands tableaux ne dessinent que ce qui est proche de la vue.
- Grouper, verrouiller, calques (premier plan et arrière-plan), dupliquer (aussi par glissement avec Alt) ; un deuxième
  clic dans un groupe sélectionne un seul élément pour le modifier
- Copier et coller, y compris entre tableaux
- Annuler et rétablir, menu contextuel, recherche (Ctrl+F)
- De nombreux raccourcis clavier (aperçu avec recherche via `?`, les plus fréquents d’abord)
- **Bouton d’aide** en bas à gauche avec premiers pas, guide rapide et raccourcis ; également dans la recherche de commandes
- **Mise en forme pendant la saisie :** Ctrl+B, Ctrl+I et Ctrl+U s’appliquent à tout l’élément ou à la cellule, et la barre contextuelle reste utilisable sans fermer l’éditeur
- **En-tête épuré :** menu du tableau à côté du nom (exporter, importer, historique, activité, liste des éléments, enregistrer comme modèle, dupliquer, déplacer, supprimer), « Animer », boutons libellés « Partager » et « Présenter » ; ce qui ne tient pas passe dans « Plus »
- **Barre contextuelle compacte :** couleur, texte, lien, commentaire, verrouiller, plus, supprimer ; le menu « Plus » et le clic droit ont la même structure
- **Barre d'outils par fréquence d'usage** avec infobulles propres (nom et raccourci, aussi au clavier) ; touche B pour le tableau, D pour le code ; les nuanciers indiquent le nom des couleurs
- **Rotation :** notes, formes, textes, images, autocollants et traits tournent librement avec la poignée de rotation (Maj : pas de 15°), le menu contextuel (90°, réinitialiser) ou en saisissant un angle. Les connecteurs s'accrochent au contour tourné ; PNG, SVG, PDF et PowerPoint conservent la rotation, les imports PowerPoint et draw.io la lisent.
- **Organiser les cartes mentales :** « Organiser la carte mentale » sur un nœud range toute la carte des deux côtés, vers la droite ou vers le bas ; au choix, elle reste rangée à chaque modification.
- **D’un élément à l’autre au clavier :** Ctrl+flèche sélectionne le voisin, Alt+Page suiv./Page préc. suit l’ordre de lecture, Alt+Entrée entre dans un cadre, Alt+Maj+Entrée en sort et Alt+I résume le tableau. Cela fonctionne aussi en lecture seule.
- **Cartes mentales repliables :** les branches se replient avec le bouton à côté du nœud, Ctrl+. ou le menu contextuel ; un nombre indique les nœuds masqués. Les branches repliées ne sont pas exportées et la recherche les déplie en cas de résultat. Glisser un nœud sur un autre y rattache toute sa branche.
- **Rechercher et remplacer :** la recherche (Ctrl+F) respecte la casse, les mots entiers et un filtre par type d'élément, et remplace un ou tous les résultats en une seule étape d'annulation. Seul ce que l'on peut modifier change ; les cellules contenant une formule restent intactes et la saisie simultanée des autres est préservée.
- **Listes dans le texte :** « - », « * » et « 1. » commencent des listes à puces ou numérotées dans les notes, textes et formes ; Entrée continue, Tab/Maj+Tab change le niveau (jusqu'à 3), les lignes suivantes ont un retrait suspendu, y compris à l'export.
- **Vérifier l'accessibilité :** le menu du tableau trouve les couleurs difficiles à lire, les images et fichiers sans texte alternatif et les cadres sans titre unique, et corrige les contrastes en un clic.
- **Accessibilité :** les raccourcis à une seule touche peuvent être désactivés (WCAG 2.1.4) ; images et fichiers ont un texte alternatif pour les lecteurs d'écran, la liste des éléments, la recherche et l'export SVG/PowerPoint.
- **Calques pas à pas :** Page préc. et Page suiv. déplacent la sélection d’un niveau vers l’avant ou l’arrière par rapport aux éléments qu’elle touche.
- **Opacité :** Rendre translucides notes, formes, textes, images, stickers et traits de stylo (10–100 %), y compris dans les exports image et PowerPoint.
- **Couleurs personnelles :** Mémoriser jusqu’à 30 couleurs dans le navigateur et prélever une couleur à l’écran (pipette, navigateurs basés sur Chromium).

### Collaboration en temps réel
- Les modifications apparaissent immédiatement chez tous les participants
- **Curseurs en direct avec noms :**
  - La sélection des autres est marquée en couleur et porte leur nom ; la personne qui est en train d'écrire s'affiche
    avec « ✎ Nom écrit … ». Déplacer, redimensionner et une fiche ouverte s'affichent de la même façon ; rien n'est verrouillé.
  - Les personnes en dehors de votre vue apparaissent sous forme de flèche au bord de l'écran ; un clic permet de les rejoindre.
  - Les personnes absentes (autre onglet) sont grisées ; les vues de tous figurent sous forme de cadres dans la mini-carte.
  - Les pointeurs de souris des autres peuvent être masqués dans les paramètres.
- **Écrire ensemble :** Plusieurs personnes peuvent écrire en même temps dans la même note, forme, étiquette ou cellule sans perdre un caractère. Chacun voit où écrivent les autres.
- **Chat du curseur :** Avec `/`, affichez un court message directement à côté de votre propre pointeur de souris, sans créer de commentaire
- Liste des participants avec « Suivre » (suivre la vue d'une personne), « Tout le monde me rejoint » et « Tout le monde me suit »
- **Mode privé :** Au début, tout le monde collecte en secret : les nouveaux contenus ne sont visibles que par leur
  auteur, jusqu'à ce qu'ils soient révélés ensemble. Le serveur ne communique auparavant les contenus à personne d'autre. Vos propres contributions peuvent aussi être révélées une à une pendant que le mode continue.
- Réactions volantes (emojis) et pointeur laser
- Reconnexion automatique ; les modifications non envoyées ne sont pas perdues
- **État de l'enregistrement** dans l'en-tête : « Enregistré » seulement lorsque toutes vos modifications sont arrivées
  dans la base de données ; sinon « Enregistrement en cours … », « Hors ligne – n en attente » ou « Enregistrement
  retardé ». Tant que des modifications restent bloquées hors ligne, le navigateur demande confirmation avant la
  fermeture de la page.
- **Indicateur de chargement :** À l'ouverture d'un tableau, un indicateur de chargement apparaît après un court
  instant et, après quelques secondes, avec une indication sur un éventuel proxy. La page d'accueil affiche des
  espaces réservés, les requêtes plus longues une barre de progression.
- **Pas de conflit en éditant à plusieurs :** Si plusieurs personnes modifient le même élément au même moment, toutes obtiennent le même résultat. Les modifications de propriétés différentes (par exemple la couleur et le texte) sont conservées ; pour une même propriété, la dernière modification arrivée au serveur l'emporte.
- **Fonctionne aussi dans les réseaux restrictifs :** Aucun WebSocket n'est nécessaire. La transmission en temps réel passe par
  Server-Sent Events (HTTP normal). Si ceux-ci sont aussi bloqués ou mis en mémoire tampon par un proxy, vibeboard passe
  au long polling au plus tard après quatre secondes et le mémorise dans le navigateur pendant sept jours : le tableau
  suivant s'ouvre alors sans attente. Avec `?transport=sse` ou `?transport=poll`, la méthode peut être imposée.

  *Pourquoi cela peut-il prendre du temps derrière un proxy direct ?* Server-Sent Events est une réponse HTTP qui ne se
  termine jamais. Certains proxys (et antivirus dans les proxys) retiennent les réponses jusqu'à ce qu'elles soient
  complètes ou qu'un tampon soit plein : rien n'arrive alors d'abord dans le tableau. C'est pourquoi vibeboard envoie
  au début 2 Ko de caractères de remplissage (suffisant pour de nombreux proxys) et détecte un flux bloqué à
  l'absence du message de démarrage.

### Travail en équipe
- **Notifications :** Cloche sur la page d'accueil et dans le tableau pour les @mentions, les réponses et les
  commentaires attribués : en direct et, si souhaité, par e-mail (au plus un par tableau toutes les dix minutes,
  désactivable dans le profil).
- **Mentions sur le tableau :** @nom dans une note, un texte ou une forme prévient la personne.
- **Suivre d'un tableau à l'autre :** Le suivi continue sur le tableau suivant si vous le connaissez déjà et pouvez l'ouvrir ; vous pouvez amener une seule personne à votre vue.
- **Photo de profil et courte description** pour les comptes qui partagent un tableau.
- **Historique d'activité :** qui a créé, modifié, supprimé ou commenté quoi et quand, de façon résumée, avec saut vers
  l'élément. À l'ouverture, un avis montre les modifications des autres depuis la dernière visite et les marque sur le canevas.
- **Rôle « Commenter »** entre consulter et modifier : pour les services métiers, les clients ou les revues.
- **Équipes et dossiers :** Partagez des tableaux avec toute une équipe (modifier, commenter ou consulter), dossiers
  personnels et dossiers dans l'équipe. Les nouveaux membres sont **invités** par adresse e-mail et doivent accepter
  l'invitation (page d'accueil ou cloche) ; les administrateurs de l'équipe voient les invitations en attente et peuvent
  les retirer.
- **Espaces de travail :** Regroupez des tableaux liés sur une page d'aperçu avec une description et des sections dans
  l'ordre de votre choix. Les personnes et les équipes y reçoivent un rôle (consulter, commenter, modifier ou gérer)
  valable pour tous les tableaux inclus. Avant d'ajouter un tableau, vous voyez qui y aura accès.
- **Invitation sans compte :** Les tableaux et les équipes peuvent aussi être partagés avec des adresses qui ne sont pas
  encore inscrites. Après une demande de confirmation, un e-mail d'invitation est envoyé ; après l'inscription via le
  lien, le tableau est partagé ou la personne fait partie de l'équipe.
- **Liens invités :** Les personnes sans compte consultent ou commentent un seul tableau : limité dans le temps, blocable à
  tout moment, désactivé par défaut. Avec le niveau facultatif « Contributions », les invités créent aussi leurs propres notes et ne modifient que celles-ci.
- **Enregistrer des visites guidées :** Vue, pointeur de souris et pointeur laser, avec le son et l'image de la caméra si souhaité (caméra désactivée par défaut, activée par l'administration) ; le début et la fin peuvent ensuite être raccourcis ; d'autres
  personnes lisent la visite guidée et peuvent naviguer elles-mêmes pendant ce temps.
- **Réactions :** Emojis directement sur les notes, les cartes et autres, avec nombre et noms, y compris pour les
  lecteurs (clic droit).
- **Étiquettes et filtres :** Étiqueter les notes, les cartes et les formes ; le filtre estompe tout le reste
  (par étiquette, couleur, personne, réactions, actions), uniquement dans votre propre vue.
- **Pièces jointes :** Déposez sur le tableau des fichiers PDF, Word, Excel, PowerPoint, OpenDocument, texte, CSV et JSON ;
  les PDF avec aperçu de la première page et visionneuse (pdf.js), le tout avec analyse antivirus et en téléchargement. Une liste montre tous les fichiers du
  tableau avec leur taille, leur origine et leurs emplacements, et permet de les supprimer.
- **Fichiers sur les cartes :** joignez des documents, des images, du son et de la vidéo directement à une carte (20 au maximum) et ouvrez-les sur place, y compris en lecture seule ou en tant qu’invité. Le serveur retire des images le lieu et l’appareil.
- **Audio et vidéo :** Déposez des fichiers MP4, WebM, MOV, MP3, M4A, OGG et WAV sur le tableau et lisez-les sur place. Rien ne démarre tout seul et rien n'est converti : la lecture dépend du navigateur. Les droits sont vérifiés pour chaque partie d'un fichier.
- **Insérer depuis une adresse web :** Le serveur télécharge une image ou un document public et le place sur le tableau. Désactivé par défaut.
- **Recherche d’images (désactivée par défaut) :** cherchez sur Pixabay depuis le tableau. Le serveur envoie les requêtes avec votre propre clé d’API, et une copie vérifiée arrive sur le tableau.
- **Fichiers de Nextcloud et WebDAV (désactivé par défaut) :** connectez votre propre compte, parcourez vos dossiers et placez un fichier sur le tableau sous forme de copie vérifiée. L’administration enregistre les serveurs ; vos identifiants sont chiffrés et vous seul voyez vos fichiers. Lecture seule. Testé avec une réplique, pas avec de vrais serveurs.
- **Fonctions d’IA (désactivées par défaut) :** résumez les contenus sélectionnés, regroupez des notes par thème ou ressenti, traduisez des textes et créez un diagramme ou une carte mentale à partir d’une description. L’administration indique son propre service : une interface compatible OpenAI, y compris pour des modèles auto-hébergés, ou l’Anthropic Messages API. Avant tout envoi, une boîte de dialogue montre les textes et leur destination ; les résultats restent un aperçu jusqu’à leur insertion. Les contenus privés et masqués ne sont jamais envoyés. Testé avec une réplique, pas avec de vrais services. Voir [AI features](docs/integrations.md#ai-features) (en anglais).
- **Formes personnelles :** importez des dessins SVG pour vous ou votre équipe et placez-les depuis le panneau des formes. Chaque fichier est nettoyé ; le tableau reçoit une copie.
- **Titres :** marquez des textes comme titre 1 à 5. Le plan, les lecteurs d’écran, SVG, PowerPoint et les signets PDF les utilisent.
- **Bordures de cellules :** couleur et style de trait par cellule, ligne, colonne ou pour tout le tableau.
- **Préréglages d’outils :** enregistrez sous un nom les réglages du stylo, du surligneur, des notes, des formes et du texte, et choisissez une taille de police par défaut.
- **Palettes pour les cadres :** huit palettes recolorent un cadre avec ses notes, formes, textes et lignes, avec aperçu et une seule étape d’annulation. Les éléments verrouillés restent inchangés.
- **Blocs de mise en page :** compositions groupées prêtes à l’emploi, comme une frise, une comparaison ou des chiffres clés.
- **Connexions en liste :** Ctrl+. montre où mènent les lignes d’un élément et permet de s’y rendre, aussi avec un lecteur d’écran.
- **Intégrer des tableaux dans d’autres pages :** Affichez un tableau ou un seul cadre dans votre intranet, en lecture seule et sans compte, avec expiration et révocable à tout moment. Désactivé par défaut ; l’administration indique les sites autorisés.
- **Conférence du tableau :** Ajoutez l’adresse d’une visioconférence ou créez une salle au nom aléatoire sur votre propre serveur (par exemple Jitsi). Elle s’ouvre dans un nouvel onglet, sans script externe et sans transmettre de nom. Désactivée par défaut.
- **Tableaux sur écrans :** Ouvrez `/display` sur l’écran de la salle de réunion et saisissez dans le tableau le code affiché. L’écran n’a pas besoin de compte, ne peut que consulter ce tableau et n’affiche que ce qu’afficherait un tableau intégré. Limité à 24 heures au plus, déconnexion possible à tout moment. Désactivé par défaut.
- **Aperçus de liens et contenus intégrés :** les adresses web collées deviennent des cartes avec titre, description et image ; les contenus des hôtes autorisés par l'administration, par exemple des vidéos, s'ouvrent directement sur le tableau après un clic. Les deux sont désactivés par défaut.
- **Connexion aux messageries (webhooks) :** Notifications vers votre propre messagerie (Microsoft Teams, Slack, Matrix ou JSON),
  canaux d'équipe pour les nouveaux tableaux d'équipe et résumés de rétros. Désactivé par défaut, avec protection contre
  les appels vers le réseau interne.
- **Chat du tableau :** Messages permanents par tableau dans le panneau latéral, avec réponses, réactions, @mentions et compteur de non lus. Peut écrire toute personne autorisée à commenter, y compris les invités ; désactivable dans l’administration.
- **API publique :** Des scripts et d’autres programmes lisent et modifient tableaux et éléments via `/api/v1` avec des jetons d’accès personnels. Désactivée par défaut ; guide : [docs/api.md](docs/api.md), description : [docs/openapi.yaml](docs/openapi.yaml).
- **Recherche dans le contenu des tableaux :** Le champ de recherche de la vue d’ensemble trouve aussi les notes, textes, cartes, tableaux et commentaires de tous les tableaux accessibles et mène directement à l’endroit.
- **Suivre les modifications d’un tableau :** Sur demande, la cloche signale les modifications des autres en votre absence, regroupées et avec une fréquence d’e-mails au choix.
- **Restaurer des éléments supprimés :** L’historique d’activité permet de remettre des éléments supprimés à leur ancienne place tant que court le délai de la corbeille.
- **Favoris et étiquettes de tableaux :** Marquer des tableaux d’une étoile et les retrouver dans une vue dédiée ; attribuer jusqu’à 8 étiquettes par tableau et filtrer la vue d’ensemble.
- **Description, icône et statut :** Les tableaux indiquent leur sujet et s’ils sont à l’état de brouillon, en révision, approuvés, terminés ou obsolètes ; la vue d’ensemble se filtre par statut. Les cadres peuvent aussi porter un statut.
- **Code QR pour les liens :** La boîte de dialogue de partage affiche les liens du tableau, d’invité et de modèle sous forme de code QR, généré dans le navigateur.
- **Niveaux de confidentialité :** L’administration définit des niveaux qui signalent les tableaux et peuvent interdire le partage par lien, les invités, la copie et les fonctions d’IA, y compris pour les partages existants. Les copies héritent du niveau.
- **Conservation légale :** L’administration place des tableaux ou des personnes sous conservation. Tant qu’elle dure, rien n’y est supprimé définitivement, et un tableau peut être exporté avec sommes de contrôle pour un contrôle. L’état initial est aussi conservé ; les états intermédiaires ultérieurs ne le sont que dans les versions.
- **Membres externes de l’équipe :** Ils travaillent sur les tableaux de l’équipe, mais ne voient les autres externes ni dans les listes ni dans les suggestions et n’invitent personne sur ces tableaux. Les personnes présentes en même temps sur un tableau restent visibles.
- **Actualités par tableau :** Une chronologie avec les nouveaux membres, les vérifications et vos messages d’état, à suivre et à imprimer en PDF.
- **Fil d’activité :** Sur demande, la page d’accueil affiche les nouveaux tableaux, les messages d’état et les sessions en cours sur les tableaux communs, sans heures ni évaluation des personnes. Désactivé par défaut.
- **Lien de modèle :** Toute personne disposant d’un compte et du lien obtient, après confirmation, sa propre copie du tableau, sans accès à l’original. Limité dans le temps, révocable, désactivé par défaut.
- **Modèles pour des espaces entiers :** Enregistrez un dossier de 30 tableaux au maximum comme un seul modèle et recréez-les tous en une fois. Les liens entre les tableaux mènent alors aux nouveaux.
- **Paquets de modèles :** Exportez vos modèles dans un fichier et importez-les dans une autre installation. Les fichiers sont vérifiés comme tout envoi, sans service externe.
- **Avertissement pour les liens externes :** Sur demande, la destination réelle s’affiche avant l’ouverture d’un site externe ; l’administration peut l’imposer. Désactivé par défaut.
- **Archiver des tableaux :** Les tableaux archivés sont en lecture seule pour tous et disparaissent des vues habituelles ; ils restent lisibles, exportables et copiables, et le propriétaire peut les restaurer à tout moment.
- **Nettoyer les tableaux inutilisés :** Sur demande, vibeboard place dans les archives ou à la corbeille les tableaux que personne n’a utilisés depuis longtemps. Les propriétaires et copropriétaires sont prévenus auparavant et peuvent les conserver. Désactivé par défaut.
- **Mot de passe pour les liens :** Protéger le partage par lien et les liens invités par un mot de passe supplémentaire ; l’administration peut l’exiger pour les nouveaux liens. Le modifier retire l’accès à toutes les personnes entrées par le lien.
- **Gestion partagée :** Le propriétaire peut autoriser les personnes qui modifient à gérer les participants et définir qui peut copier et exporter le contenu (pas de protection technique contre la copie, car le navigateur reçoit le contenu pour l’afficher).
- **Copropriétaires :** Plusieurs personnes peuvent être responsables d’un tableau ; seul le propriétaire peut le supprimer, le transférer ou nommer des copropriétaires.
- **Quota de stockage :** l'administration peut limiter l'espace occupé par les fichiers, les images et messages vocaux des commentaires, les enregistrements et les modèles d'espaces d'un compte ; chacun voit sa propre utilisation dans son profil.
- **Règles de partage :** L’administration fixe le niveau maximal du partage par lien, met fin aux partages inutilisés et choisit le rôle proposé lors de l’invitation.
- **Liens d’invitation d’équipe :** Les responsables d’une équipe créent des liens avec une expiration et un nombre maximal d’adhésions. On rejoint l’équipe après connexion et confirmation, toujours comme simple membre. Désactivé par défaut.
- **Équipes par domaine d’e-mail :** L’administration associe des domaines à une équipe ; toute personne ayant une adresse confirmée de ce domaine en devient membre à la connexion.

### Animation
- **Droits d'animation :** Verrouiller la modification pour les participants, réserver le minuteur, le vote, la session
  d'estimation et le mode privé aux animateurs, verrouiller des éléments individuels (p. ex. les arrière-plans de modèles)
  pour les participants. D'autres animateurs peuvent être ajoutés via le menu de l'avatar. Le serveur applique tous les
  verrous.
- **Minuteur** pour tous les participants, avec pause, prolongation et signal sonore
- **Votes** avec un nombre de voix réglable par personne ; les voix restent masquées jusqu'à la fin, puis une liste de résultats s'affiche
- **Votes ciblés :** limités à un cadre et à des types d’éléments, points ou approuver/rejeter, « J’ai fini », fin automatique, réouverture, résultat en image
- **Mode incognito :** personne ne voit qui est là ni de qui viennent les nouvelles contributions, au besoin seulement pendant un vote ; pas d’anonymat vis-à-vis de l’administration du serveur
- **Mise en lumière et passage de relais :** mettre une zone en lumière pour tous, passer une présentation en cours à une autre personne
- **Échelle d’accord :** tout le monde évalue une affirmation sur une échelle ; avant le résultat, seul le nombre de votes est visible, ensuite seule la répartition
- **Stickers interactifs et piles de notes :** les stickers changent d’état au clic, les participants prennent des notes une à une dans une pile
- **Sons et stylet :** musique discrète avec le minuteur, sons quand d’autres modifient quelque chose, dessin uniquement au stylet (tout est facultatif)
- **Session d'estimation** avec cartes masquées pour une carte ou une file de plusieurs (progression visible par tous, « Carte suivante ») : jeu de Fibonacci, de tailles de t-shirt ou d'heures ;
  les valeurs restent masquées jusqu'à la révélation. Ensuite apparaissent la moyenne, la médiane et l'étendue, et le
  résultat peut être repris comme story points.
- **Travail en groupes dans des cadres :** Répartissez les personnes présentes dans des cadres, au hasard ou à la main. Chacune est amenée à son cadre, avec la vue maintenue si vous le souhaitez ; à la fin, chacun retrouve sa place précédente.
- **Mode présentation** : les cadres deviennent des diapositives (plein écran, touches fléchées et espace, environnement masqué)
- **Présenter à tout le monde :** les participants suivent automatiquement les diapositives dans une vue réduite, les retardataires sont intégrés, et « Explorer par moi-même » et « Suivre de nouveau » leur laissent le choix ; les saisies en cours ne sont pas interrompues
- **Zones masquées :** Les animateurs masquent un cadre ; les participants ne voient qu'un cache jusqu'à la révélation.
  Le serveur ne communique pas le contenu auparavant.
- **Lever la main :** Tous les participants, y compris lecteurs et invités, peuvent demander la parole ; les personnes qui animent ou présentent voient l’ordre, et celles qui animent peuvent baisser les mains.
- **Masquer des diapositives :** La présentation et le PDF ignorent les cadres masqués ; PowerPoint les reçoit comme diapositives masquées.
- **Notes du présentateur :** Notes par cadre, visibles uniquement par les personnes qui peuvent modifier le tableau ; pendant la présentation, une fenêtre séparée les affiche avec la diapositive suivante et le temps écoulé.
- **Vue par défaut :** Les propriétaires choisissent sur quoi s’ouvre un tableau : canevas, cadre, kanban, chronologie, matrice ou plan, au besoin en mode focus avec ce seul contenu. Le focus est un affichage, pas une protection d’accès.
- **Notes du tableau :** Panneau latéral pour du texte mis en forme sur l’ensemble du tableau, avec renvois vers des éléments, édition à plusieurs et impression en PDF.
- **Documents sur le tableau :** Textes longs mis en forme : titres, listes, listes à cocher, citations, code et liens. Sur le tableau, une carte montre le titre et le début ; le texte s’ouvre dans sa propre vue avec plan, édition à plusieurs, import et export Markdown et impression en PDF.
- **Copies synchronisées :** un élément, une sélection ou un cadre avec son contenu apparaît de nouveau sur le même tableau ou sur un autre. La copie suit l’original et se modifie là-bas. Chacun ne voit que ce qu’il peut ouvrir dans l’original ; les autres voient un emplacement neutre. « Détacher » en fait des éléments normaux.

### Rétrospectives
- **Déroulement guidé** (bouton 🔁) : Check-in → Revue → Collecter → Révéler → Regrouper → Voter → Discuter →
  Actions → Clôture. À chaque étape, vibeboard configure les outils adaptés (collecte masquée et, si souhaité,
  anonyme, minuteur, vote sur des thèmes, discussion, sondages).
- **Groupes de thèmes :** Sélectionner des contributions → « Former un groupe de thèmes » ; le vote porte ensuite sur des thèmes.
- **Mode discussion :** Les thèmes dans l'ordre des voix, le thème en cours est mis en évidence pour tous, minuteur par
  thème et question « Continuer à discuter ? 👍 ✋ 👎 ».
- **Contributions anonymes :** Sans nom même après la révélation : aucun n'est enregistré.
- **Sondages rapides :** Baromètre d'humeur, Fist of Five, ROTI, bilan de santé de l'équipe, question libre : anonymes,
  avec évolution sur la série de rétros.
- **Activités :** Nuage de mots, échelle, classement commun, quiz avec bonne réponse et matrice 2×2 : anonymes ; sur demande, le
  résultat est placé sur le tableau sous forme d'éléments modifiables.
- **Actions avec suivi :** Contribution → « Consigner comme action » (personne, échéance) ; apparaît sous « Mes
  tâches ». « Créer la prochaine rétro » reprend la structure ; la rétrospective y montre les actions ouvertes de la
  dernière rétro, à cocher ou à reporter.
- **Résumé** en Markdown, PDF, par e-mail aux personnes concernées ou dans le canal de l'équipe.
- **Roue de la fortune et ordre de parole** : tout le monde voit le même résultat.

### Travail de projet
- **Panneau des tâches** par tableau :
  - Toutes les cartes sous forme de liste, groupées par statut, avec les sommes de story points.
  - Filtres « Ouverte », « Attribué à moi », « En retard » ; un clic mène à la carte.
- **Mes tâches** sur la page d'accueil : toutes les cartes qui me sont attribuées dans tous mes tableaux, triées par échéance.
- **Avis d'attribution et rappels :** Toute personne désignée responsable sur une carte ou dans la colonne Personnes d'un tableau l'apprend par la cloche et par e-mail. Une fois par jour, vibeboard rappelle les cartes, commentaires attribués et lignes de tableau bientôt à échéance ; le délai se règle dans le profil.
- **Plusieurs responsables :** Jusqu’à trois personnes par carte ; elle apparaît dans « Mes tâches » pour chacune.
- **Historique des versions :**
  - Enregistrer des états, versions automatiques toutes les 30 minutes pendant l'édition.
  - Lire les versions enregistrées en accéléré (1× à 4×) et copier des éléments d’une ancienne version dans le tableau actuel.
  - Restaurer des états antérieurs (l'état actuel est enregistré auparavant) ou les ouvrir comme copie.
- **Importer des cartes** depuis CSV, Excel, Jira ou Azure DevOps :
  - Les colonnes comme Summary, Assignee, Status, Due Date, Story Points, Priority, Labels sont reconnues.
  - En option, les cartes sont disposées en colonnes Kanban selon le statut.
- **Liens directs** vers des éléments individuels : `/board/<id>#el=<elementId>`

### Relecture et tâches
- **Relire des documents sur le tableau :** Placez toutes les pages d'un PDF dans un cadre, puis commentez et dessinez dessus. Les fichiers Office fonctionnent avec le convertisseur facultatif.
- **Validations :** Soumettez des cadres et des fichiers à la relecture. Le rôle de commentaire suffit, toute modification annule une validation et le statut s'affiche sur l'élément. Les vérifications ouvertes figurent sous « À vérifier » dans « Mes tâches », et chaque tour est conservé avec ses motifs. S’y ajoutent « Accepter avec modifications », un verrouillage facultatif du contenu jusqu’à la décision, un rappel après l’échéance et le cadre approuvé en PDF.
- **Kanban, chronologie et matrice :** D'autres vues des mêmes cartes, utilisables sans souris. Chaque colonne a un « + » pour la saisie rapide et affiche son total de story points ; « Bloquée par » relie les cartes, avec des flèches sur la chronologie. Toutes les vues regroupent et filtrent par statut, personne, priorité et champs personnalisés ; le Kanban propose aussi des lignes, et la matrice classe selon deux propriétés, par exemple équipe et sprint.
- **Organigramme :** À partir d'un texte en retrait ou d'un fichier CSV avec nom, rôle et responsable ; il s'organise tout seul et se remanie et se replie comme une carte mentale.
- **Champs de carte personnalisés :** Chaque tableau peut définir ses champs (texte, nombre, date, choix), les afficher sur la carte et regrouper le Kanban par un champ de choix. La recherche, le CSV et l'API les prennent en compte.
- **Saisie rapide des cartes :** Avec l'outil carte, vous tapez le titre directement sur la carte ; les détails se trouvent sous « Modifier la carte ».
- **Sur téléphone :** « Sélectionner plusieurs » pour la sélection multiple tactile ; les bandeaux se replient pour les participants et les messages s'affichent en haut.
- **Jira et Azure DevOps :** Cartes et tickets synchronisés dans les deux sens.
- **Mise en page automatique et couloirs :** Organisez des éléments reliés ou des cartes mentales en un clic.
- **Graphiques à partir de tableaux :** Barres, courbes et secteurs qui suivent les données.
- **Cellules fusionnées :** Des titres sur plusieurs colonnes ou lignes ; aucun contenu n’est perdu lors de la fusion.
- **Convertir et ranger :** Convertir notes, formes, textes et cartes entre eux ou en cadres, entourer la sélection d’un cadre, restreindre la sélection à un type d’élément, insérer une forme dans une ligne, sélection au lasso, agrandir une zone, vider le contenu de plusieurs éléments, rayon des coins des rectangles, traits droits avec Maj.
- **Couleur d’arrière-plan du tableau :** Une couleur pour tous, avec une grille et un texte assortis, aussi dans les exports, présentations et intégrations.
- **Images et croquis :** Bordures, coins arrondis et cercle, recadrage, extrait en copie, remplacement, retour à la taille d’origine ; pression du stylet et croquis convertis en formes.

Plus d'informations : [docs/integrations.md](docs/integrations.md) (en anglais).

### Export et import
- PNG (tableau entier ou sélection) et SVG
- Cadres sélectionnés, séparément, en PDF ou PNG
- PowerPoint : une diapositive par cadre avec texte et formes modifiables, le titre du cadre dans le champ de titre
- Dessin Visio (`.vsdx`) de tout le tableau avec formes, lignes, textes et tableaux modifiables ; ouvert dans LibreOffice Draw, non testé dans Visio
- Fichier BPMN 2.0 (`.bpmn`) du tableau, des cadres choisis ou de la sélection, avec la disposition ; un dialogue indique ce que BPMN ne peut pas exprimer. Vérifié avec le schéma BPMN, non testé dans d'autres logiciels
- Import depuis draw.io, PowerPoint et Visio (`.vsdx`) : formes, textes, connecteurs et pages sous forme de cadres ; un dialogue indique ce qui n’a pas pu être repris. Testé avec des fichiers construits selon le format, pas avec des fichiers issus de Visio
- Fichier PDF avec une page image par cadre dans l'ordre et la taille du cadre, titres en signets, généré dans le navigateur ; « Imprimer en PDF » garde le texte sélectionnable
- Fichier JSON avec tous les éléments ; import dans le tableau ou comme nouveau tableau. Il ne contient ni pièces jointes, ni images et messages vocaux des commentaires, ni notes du présentateur ; vibeboard indique ce qui manque. Pour une sauvegarde complète, sauvegardez la base de données
- Cartes depuis CSV/tableaux, diagrammes à partir d'un texte (voir ci-dessus)
- Tableaux depuis des fichiers Excel (.xlsx), OpenDocument (.ods) et CSV
- Résultats de vote en CSV ou sous forme de tableau sur le board
- CSV : tableau entier, sélection ou une seule table, avec protection contre l’injection de formules
- Copier la sélection dans le presse-papiers sous forme d’image ou de texte brut

### Aperçu
- Navigation à gauche : « + Nouveau tableau », Accueil, Mes tâches, tous les tableaux / personnels / partagés, dossiers
  personnels, équipes (avec les dossiers comme filtre) ; à droite n'apparaît que l'affichage choisi
- Accueil : barre de modèles repliable, avis sur les tâches arrivant à échéance, tableaux modifiés récemment
- Tableaux personnels et partagés avec vignettes
- Recherche, tri, partage, renommage, duplication, suppression, quitter un tableau
- Cartes ou liste, triées par dernière modification, création, nom ou dernière visite ; le choix est enregistré dans le compte
- Sélectionner plusieurs tableaux pour les déplacer, étiqueter, télécharger, archiver ou supprimer ensemble ; dupliquer un dossier avec ses tableaux
- **Corbeille :** Les tableaux supprimés restent restaurables pendant 30 jours (réglable), puis ils sont supprimés définitivement. Plusieurs tableaux, ou tous, peuvent être sélectionnés pour les restaurer ou les supprimer ensemble.
- Nouveau tableau directement à partir d'un modèle, y compris à partir de **modèles personnels** (enregistrer un tableau
  ou une sélection comme modèle personnel ou d'équipe)
- **Application installable (PWA) :** utilisable dans sa propre fenêtre depuis le navigateur via « Installer l'application » (menu du compte)
- « Mes tâches » sur tous les tableaux (cartes et commentaires attribués)
- Cloche avec notifications
- Transférer la propriété d'un tableau à un membre ou à une personne de vos équipes ; l'ancien propriétaire reste éditeur.
- Demander l'accès : toute personne connectée qui ouvre un tableau sans autorisation peut demander l'accès au propriétaire (avec le rôle souhaité et un message) ; lecteurs et commentateurs peuvent demander davantage de droits. Le propriétaire accepte ou refuse dans la boîte de dialogue de partage. Désactivable dans l'administration.

---

## Modèles

| Catégorie | Modèles |
|-----------|----------|
| Brainstorming | Brainstorming, Carte mentale, Six perspectives, Crazy 8s, Pour et contre |
| Réunions et rétros | Start · Stop · Continue, Mad · Sad · Glad, 4L, voilier, étoile de mer, DAKI, rétro chronologie, montgolfière, Speedcar, Tour de sujets ouverts, Radar d'équipe, Daily Stand-up, Check-in / Icebreaker |
| Agile et projets | Kanban, Matrice d'Eisenhower, Matrice impact/effort, Project Canvas, Roadmap produit, Frise chronologique, Diagramme de Gantt, User Story Map, Planificateur hebdomadaire |
| Stratégie | Analyse SWOT, Carte des parties prenantes, Business Model Canvas¹, Lean Canvas¹, Planification OKR, Matrice de décision |
| Design et UX | Customer Journey Map, Empathy Map, User Persona, Moodboard, Wireframe |
| Développement logiciel | Planification de sprint, Kanban de développement avec limites WIP, Definition of Ready et Done, Architecture (contexte C4), Diagramme ER, Event Storming, Triage des bugs, Matrice de dette technique, Planification des releases, Conception d'API, Décision d'architecture (ADR) |
| UML | Diagramme de classes, Diagramme de cas d'utilisation, Diagramme d'activité, Diagramme d'états, Diagramme de composants, Diagramme de déploiement, Diagramme de séquence |
| Gestion de projet | Kick-off de projet, Matrice des risques, Journal RAID, État du projet, Plan des jalons, Matrice RACI, Planification inter-équipes, Lessons Learned |
| Gestion des services informatiques | Post-mortem d'incident, Cellule de crise Major Incident, Analyse de problème (est / n'est pas), Demande de changement et CAB, Service Blueprint, SIPOC, Analyse de la chaîne de valeur, Catalogue de services, Passation d'astreinte, Runbook, Revue de SLA / de service, Modèle de processus (BPMN) : incident |
| Infrastructure informatique | Plan réseau, Occupation des racks, Plateforme de conteneurs (cluster) |
| Diagrammes | Logigramme, Organigramme, Ishikawa (arête de poisson), Méthode des 5 pourquoi |

¹ Adaptation d'une œuvre sous CC BY-SA 3.0, voir [Licence](#licence).

---

## Installation

### Avec Docker (recommandé)

```bash
git clone https://github.com/laserrapt0r/vibeboard.git
cd vibeboard
cp .env.example .env            # définir POSTGRES_PASSWORD avec un mot de passe long et aléatoire
docker compose up -d --build    # démarre PostgreSQL, ClamAV et vibeboard
```

Ensuite, vibeboard est accessible à l'adresse http://localhost:3000. Le port est défini par `PORT` dans le `.env`.

Voici la suite :
1. Lors du premier accès, l'inscription s'ouvre. **Le premier compte devient automatiquement administrateur.**
2. Sous **Administration → Serveur de messagerie**, saisissez l'accès SMTP. Ce n'est qu'ensuite que d'autres personnes
   pourront s'inscrire, car chaque inscription nécessite une confirmation par e-mail.
3. Sous **Administration → Général**, saisissez l'adresse publique si vibeboard est accessible via un nom de domaine.
4. Recommandé : configurer la connexion à deux facteurs dans le profil, sous « Sécurité et appareils ».

Sinon, `ADMIN_EMAIL`, `ADMIN_PASSWORD` et, en option, `ADMIN_NAME` dans le `.env` créent l'administrateur au démarrage
(la connexion se fait avec l'adresse e-mail).

ClamAV a besoin d'environ 1,5 Go de mémoire. Au premier démarrage, il télécharge les signatures de virus pendant
quelques minutes ; d'ici là, les téléversements sont refusés avec un avis.

Commandes utiles :

```bash
docker compose logs -f app                                        # journal
docker compose down                                               # arrêter (les données sont conservées)
docker compose exec -T db pg_dump -U vibeboard vibeboard > backup.sql  # sauvegarder la base de données
docker compose --profile mailtest up -d                           # en plus, serveur de messagerie de test (Mailpit)
```

Avec le profil `mailtest`, vous saisissez dans l'administration le serveur SMTP `mailpit`, le port `1025` et le
chiffrement « aucun ». Tous les e-mails apparaissent alors à l'adresse http://localhost:8025, accessible uniquement depuis l'ordinateur qui exécute Docker.

La base de données fournie fonctionne avec un utilisateur qui a tous les droits sur ce serveur PostgreSQL. Son port n'est pas
publié, seule l'application y accède. Sur un serveur partagé ou existant, créez un utilisateur distinct, propriétaire
uniquement de la base de données de vibeboard.

### Sans Docker

Prérequis : Node.js ≥ 20.15, PostgreSQL ≥ 13, ClamAV (`clamd`) pour les téléversements et `pg_dump` pour les sauvegardes avant les mises à jour.

```bash
npm ci
DATABASE_URL=postgres://benutzer:kennwort@localhost:5432/vibeboard \
CLAMAV_HOST=127.0.0.1 BACKUP_DIR=/var/backups/vibeboard node server.js
```

Les tables sont créées et migrées automatiquement au démarrage.

---

### Sur Kubernetes

Il existe un [chart Helm](deploy/helm/README.md) et des manifestes dans [deploy/kubernetes](deploy/kubernetes/README.md). L'application doit tourner avec exactement une réplique.

## Configuration

Variables d'environnement (avec Docker, dans le `.env`). ¹ Fixé dans le conteneur : avec Docker, une entrée dans le `.env` est sans effet, utilisez un
`docker-compose.override.yml` ([exemple](docs/authentication.md#certificates-from-your-own-ca)) :

| Variable | Valeur par défaut | Signification |
|----------|----------|-----------|
| `PORT` | `3000` | Port HTTP |
| `HOST` ¹ | `0.0.0.0` | Adresse de liaison |
| `POSTGRES_PASSWORD` | – (obligatoire) | Mot de passe de la base de données dans la configuration Docker |
| `POSTGRES_DB`, `POSTGRES_USER` | `vibeboard` | Nom et utilisateur de la base de données dans la configuration Docker |
| `DATABASE_URL` | `postgres://vibeboard:vibeboard@localhost:5432/vibeboard` | Connexion à la base de données sans Docker (ou bien `PGHOST`, `PGUSER`, `PGPASSWORD`, `PGDATABASE`, `PGPORT`) |
| `PUBLIC_URL` | – | Adresse publique pour les liens dans les e-mails, p. ex. `https://board.example.de` |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | – | Crée cet administrateur lors de la configuration initiale – uniquement s'il n'existe pas encore d'administrateur actif ni de compte avec cette adresse (`ADMIN_USERNAME` reste accepté comme nom) |
| `TRUST_PROXY` | `0` | Reverse proxy en amont : `1` (un proxy), `2` … (plusieurs à la suite) ou une liste d'adresses/réseaux de proxy, p. ex. `127.0.0.1, 172.16.0.0/12`. Évalue alors `X-Forwarded-For` et `X-Forwarded-Proto` – voir « Adresses IP réelles » |
| `CLAMAV_HOST`, `CLAMAV_PORT` | `clamav`, `3310` (Docker) | Service clamd pour l'analyse antivirus ; vide = pas d'analyseur |
| `CLAMAV_TIMEOUT` | `30000` | Attente maximale de l’analyseur par fichier, en millisecondes |
| `BLOCKED_NETWORKS` | – | Vos réseaux à adresses publiques que l’aperçu des liens, l’insertion depuis une adresse web et les webhooks ne doivent jamais consulter, séparés par des virgules ; les réseaux privés sont toujours bloqués, pour les webhooks seulement tant que l’administration n’autorise pas les cibles internes (les autoriser lève aussi cette liste pour les webhooks) |
| `CREDENTIALS_KEY` | – | Chiffre dans la base de données les identifiants d’autres services (serveur de messagerie, LDAP, Keycloak, recherche d’images, service d’IA, Jira et Azure DevOps, webhooks, Nextcloud et WebDAV) ; au moins 32 caractères aléatoires (`openssl rand -hex 32`). Sans elle, ils sont stockés en clair et les fichiers de Nextcloud et WebDAV restent désactivés. Elle ne figure ni dans la base de données ni dans ses sauvegardes : conservez-la séparément. Voir [Encrypted credentials](docs/integrations.md#encrypted-credentials) (en anglais) |
| `CREDENTIALS_KEY_OLD` | – | Uniquement lors du changement de clé : l’ancienne `CREDENTIALS_KEY` |
| `OFFICE_CONVERTER_URL` | – | Service Gotenberg pour les fichiers Office, voir [intégrations](docs/integrations.md) |
| `KRB5_KTNAME` ¹ | `/etc/krb5.keytab` | Keytab pour Kerberos, voir [connexion](docs/authentication.md) |
| `BACKUP_DIR` ¹ | `/backups` (Docker) | Répertoire des sauvegardes avant les mises à jour de la base de données ; vide = pas de sauvegarde |
| `BACKUP_KEEP` | `10` | Nombre de mises à niveau dont les sauvegardes sont conservées |
| `APP_MEMORY_LIMIT` | `0` | Limite de mémoire du conteneur de l’application, p. ex. `2g` (`0` = aucune, Docker Compose uniquement). Les limites pour les grandes requêtes simultanées en dépendent aussi. 1 Go suffit pour des fichiers jusqu’à 100 Mo ; au-delà, 2 Go sont préférables |
| `DB_MEMORY_LIMIT`, `CLAMAV_MEMORY_LIMIT`, `GOTENBERG_MEMORY_LIMIT` | `0`, `4g`, `3g` | De même pour la base de données, l’antivirus et le service de conversion (Docker Compose uniquement) |
| `APP_NODE_OPTIONS` | – | Options de Node.js, p. ex. `--max-old-space-size=3072` (Docker Compose uniquement, sinon `NODE_OPTIONS`) |
| `BOARD_CACHE_MB` | 40 % de la mémoire de Node.js | Mémoire pour les tableaux chargés, en Mo ; au-delà, ceux qui ne servent pas sont déchargés plus tôt |
| `DB_POOL_SIZE` | `10` | Connexions à la base de données |
| `DB_STATEMENT_TIMEOUT` | `600` | Durée maximale d’une requête en secondes, `0` = sans limite ; les migrations, les sauvegardes et le nettoyage en sont exemptés |
| `BACKUP_BEFORE_UPGRADE` | `1` | `0` ignore la sauvegarde (déconseillé) |
| `ALLOW_DOWNGRADE` | `0` | `1` autorise le démarrage d'une version plus ancienne sur une base de données plus récente (déconseillé) |
| `LOG_LEVEL` | `info` | Niveau de journalisation : `trace`, `debug`, `info`, `warn`, `error`, `fatal`, `silent` ; modifiable à l'exécution dans l'administration |
| `LOG_FORMAT` | `text` | `text` (lisible) ou `json` (une ligne JSON par entrée, p. ex. pour Loki, Elasticsearch, Graylog) |
| `DATA_DIR` ¹ | `./data` | Dossier contenant des tableaux JSON d'une version antérieure basée sur des fichiers, pour un import unique |

Sans réglage, Docker ne limite pas les journaux des conteneurs. Une limite se définit pour tous les conteneurs dans `/etc/docker/daemon.json`, ou par service dans ton propre `docker-compose.override.yml` (exemple au début de `docker-compose.yml`). vibeboard n'impose rien ici : un pilote de journalisation déjà configuré reste donc en place.

Tous les autres paramètres se règlent dans l'administration.

---

## Comptes et connexion

- **Connexion avec l'adresse e-mail.** Le nom n'est qu'un nom d'affichage : il peut contenir des espaces, n'a pas à être
  unique et peut être modifié à tout moment dans le profil. Les anciens comptes sans adresse e-mail peuvent se
  connecter provisoirement avec leur nom (uniquement s'il est unique) et sont invités sur la page d'accueil à ajouter
  une adresse.
- **Inscription** avec nom, adresse e-mail et mot de passe.
  - Le compte n'est actif qu'une fois le **lien de confirmation** de l'e-mail ouvert (valable 48 heures).
  - L'e-mail de confirmation peut être redemandé sur la page de connexion.
  - Les comptes jamais confirmés sont supprimés automatiquement au bout de 14 jours.
- **Les adresses e-mail jetables** sont bloquées : une liste d'environ 10 000 fournisseurs connus, sous-domaines
  compris. De plus, l'administrateur peut bloquer ses propres domaines ou n'autoriser que certains domaines, p. ex.
  le domaine de l'entreprise.
- **Mode d'inscription :**
  - *ouvert* : Après la confirmation par e-mail, le compte est actif.
  - *avec validation* : Après la confirmation, un administrateur active le compte. Les administrateurs sont informés par e-mail.
  - *fermé* : Seuls les administrateurs créent des comptes ou invitent par e-mail.
- **Règles de mot de passe** selon NIST SP 800-63B :
  - Longueur minimale de 12 caractères (réglable)
  - Sont refusés les 10 000 mots de passe les plus courants, les mots connus suivis de chiffres, les suites de touches,
    les répétitions et les mots de passe contenant le nom ou l'adresse e-mail.
  - En option, en plus, la comparaison avec « Have I Been Pwned » (k-anonymat).
  - Un indicateur de robustesse aide à choisir. Les caractères spéciaux obligatoires n'existent volontairement pas.
- **Connexion à deux facteurs (TOTP) :**
  - Configuration par code QR avec n'importe quelle application d'authentification courante
  - 10 codes de récupération pour les urgences
  - Obligatoire sur demande pour les administrateurs ou pour tous les comptes qui se connectent avec un mot de passe
- **Mot de passe oublié** par lien envoyé par e-mail (valable une heure).
- **Profil :**
  - Nom d'affichage et couleur
  - Adresse e-mail ; une nouvelle adresse n'est prise en compte qu'après confirmation, l'ancienne reçoit un avis
  - Changer le mot de passe ; les autres appareils sont alors déconnectés
- **Sécurité et appareils :** Aperçu de tous les appareils connectés avec leur dernière activité. Un seul appareil ou tous
  les autres peuvent être déconnectés.
- **Notifications** par e-mail en cas de modifications importantes pour la sécurité : mot de passe modifié, adresse
  e-mail modifiée, connexion à deux facteurs activée ou désactivée, tentative d'inscription avec une adresse déjà
  utilisée.

### Connexion externe

En plus des comptes locaux, vibeboard peut utiliser **Keycloak**, **SAML**, **LDAP/Active Directory** et **l'authentification unique Kerberos**, et les comptes peuvent être gérés via **SCIM**. Tout est facultatif et se configure sous *Administration → Connexion* ; LDAP est prérempli pour Active Directory. Plusieurs méthodes peuvent être actives en même temps, et les administrateurs locaux conservent toujours un accès de secours. Mise en place : [docs/authentication.md](docs/authentication.md) (en anglais).

## Droits sur les tableaux

- Les tableaux appartiennent à la personne qui les a créés. Le propriétaire peut
  - inviter des personnes comme *éditeurs*, *commentateurs* ou *lecteurs*, en option avec un e-mail d'invitation. L'invitation se fait via l'**adresse e-mail
    exacte** ou depuis la liste des personnes avec lesquelles on est dans une équipe. Une recherche sur tous les comptes
    n'existe volontairement pas : personne ne peut ainsi interroger les utilisateurs de l'installation. S'il n'existe pas
    de compte pour l'adresse, vibeboard propose, après une demande de confirmation, un e-mail d'invitation (valable
    30 jours ; uniquement si l'inscription est ouverte et si un serveur de messagerie est configuré).
  - partager le lien avec tous les utilisateurs connectés pour *consulter*, *commenter* ou *modifier*,
  - affecter le tableau à une **équipe** : tous les membres reçoivent alors le rôle choisi,
  - créer des **liens invités** pour des personnes sans compte (uniquement si un administrateur a activé l'accès invité),
  - gérer les membres, renommer le tableau et le supprimer.
- Les **lecteurs** voient le tableau en direct et peuvent voter, estimer, envoyer des réactions, utiliser le chat du
  curseur et le pointeur laser. L'historique des versions n'est visible que par les éditeurs.
- Les **commentateurs** peuvent en plus commenter, attribuer et résoudre des commentaires, et enregistrer des visites guidées.
- Les **invités avec « Contributions »** (désactivé par défaut) peuvent aussi créer des notes et modifier, déplacer et supprimer les leurs,
  jusqu’à un nombre fixé par invité. Tout le reste leur reste inaccessible en écriture. Le serveur décide de ce qui appartient à un invité.
- Lorsqu'un rôle provient de plusieurs sources (adhésion, équipe, espace de travail, lien), le plus élevé s'applique. Les changements de
  droits prennent effet immédiatement.
- Les **invités** ne voient que le tableau de leur lien : pas de page d'accueil, pas d'autres tableaux, pas de
  fonctions de profil ou d'équipe. À l'expiration ou au blocage du lien, leurs accès sont supprimés ; leurs
  contributions sont conservées avec leur nom.
- Les **administrateurs** ont accès à tous les tableaux.

## Administration

Sous `/admin`, réservé aux administrateurs :

- **Aperçu :**
  - Utilisateurs, part avec connexion à deux facteurs, comptes non confirmés
  - connexions échouées des dernières 24 heures
  - Tableaux, connexions actives, taille de la base de données
  - Avis sur les validations en attente et les paramètres manquants
  - **Métriques système**, actualisées toutes les 5 secondes, avec historique des 10 dernières minutes :
    - Charge CPU de vibeboard et de l'hôte, charge système
    - Mémoire de vibeboard et du conteneur ou de l'hôte
    - Temps de réponse de la boucle d'événements
    - espace disque libre pour l'application et les sauvegardes
    - Connexions à la base de données et taux de réussite du cache
    - Connexions en temps réel, durée de fonctionnement, version de Node.js
    - Les tuiles avec goulets d'étranglement sont mises en évidence en rouge.
- **Gestion des utilisateurs :**
  - Recherche et filtres (en attente, non confirmés, désactivés, administrateurs, sans deux facteurs)
  - Créer des utilisateurs, de préférence par e-mail d'invitation, afin que la personne définisse elle-même son mot de passe
  - modifier, valider, désactiver, accorder des droits d'administrateur
  - Renvoyer l'e-mail de confirmation ou confirmer l'e-mail manuellement
  - Générer un lien de mot de passe, réinitialiser les deux facteurs, terminer toutes les sessions
  - supprimer, en transférant les tableaux ou en les supprimant aussi ; le dernier administrateur est protégé
- **Tableaux :** tous les tableaux avec propriétaire, membres et partage ; changer le propriétaire, mettre à la corbeille, restaurer ou supprimer définitivement
- **Espaces de travail :** tous les espaces de travail avec leurs gestionnaires et le nombre de membres et de tableaux ; ouvrir et gérer chacun d’eux
- **Général :** Nom de l'instance, adresse publique, mode d'inscription
- **Sécurité :** Longueur minimale du mot de passe, comparaison avec « Have I Been Pwned », adresses jetables, domaines
  bloqués ou autorisés, deux facteurs obligatoires pour les administrateurs ou pour tous les comptes avec mot de passe, déconnexion après inactivité (désactivée par défaut)
- **Collaboration :** E-mails pour les mentions, liens d’invitation d’équipe (désactivés par défaut), équipes par domaine d’e-mail, accès invité (désactivé par défaut) et sa durée de validité maximale, le niveau invité « Contributions » (désactivé par défaut) et sa limite de notes, qui peut
  créer des équipes et des espaces de travail, autoriser les enregistrements et leur durée maximale, image de la caméra dans les enregistrements (désactivée par défaut), pièces jointes et taille maximale de fichier, audio et vidéo (activés par défaut) et leur taille maximale, messages vocaux dans les commentaires (désactivés par défaut) et leur durée maximale, conservation
  dans la corbeille, webhooks (désactivés par défaut) et si les cibles de webhooks internes sont autorisées, aperçus de liens
  et insertion depuis des adresses web (désactivés par défaut), formes personnelles de personnes et d’équipes (activées par défaut), recherche d’images (désactivée par défaut, nécessite votre propre clé), fichiers de Nextcloud et WebDAV et fonctions d’IA (désactivés par défaut, sous « Intégrations ») et hôtes dont les contenus peuvent être intégrés (aucun par défaut),
  intégration de tableaux dans d’autres sites (désactivée par défaut), tableaux sur écrans (désactivé par défaut), conférences (désactivées par défaut) et la règle de nettoyage des tableaux inutilisés avec aperçu (désactivée par défaut)
- **Conservation légale :** Placer des tableaux ou des personnes sous conservation, la lever et exporter un tableau pour un contrôle. L’export contient aussi des contenus privés et masqués que l’administration ne voit pas autrement, et figure dans le journal de sécurité. Tout administrateur peut ainsi lire intégralement n’importe quel tableau ; le contrôle repose sur le journal de sécurité. Une fois la conservation levée, les propriétaires peuvent supprimer définitivement le tableau aussitôt : le délai de 7 jours ne retient que le nettoyage automatique
- **Serveur de messagerie :** Hôte SMTP, port, chiffrement (STARTTLS, SSL/TLS, aucun), connexion, expéditeur,
  vérification du certificat ; e-mail de test également avant l'enregistrement
- **Design et modèles :** logo, couleur de l’en-tête, texte d’accueil et lien d’aide propre, couleurs d’accent et de palette, modèles centraux, packs de formes disponibles et packs de formes personnalisés (importer des gabarits Visio, SVG ou ZIP avec aperçu, renommer, compléter, supprimer)
- **Mentions légales :** Modifier et publier les mentions légales et la politique de confidentialité (voir ci-dessous)
- **Annonces :** courts messages pour tout le monde ou pour certaines équipes, par exemple avant une maintenance, avec un début et une fin ; ils apparaissent sur l’accueil et sur les tableaux ouverts
- **Journal :** Journal de sécurité des 12 derniers mois avec recherche, période et filtre sur plusieurs événements, aussi en fichier CSV. Il contient
  - les connexions et les tentatives échouées,
  - les modifications de mot de passe, d'e-mail et de deux facteurs,
  - les actions d'administration avec adresse IP.

### Mentions légales et politique de confidentialité

- Sous **Administration → Mentions légales**, les deux textes sont gérés et publiés. L'éditeur prend en charge une mise en forme
  simple (titres, paragraphes, listes, gras, italique, liens) et affiche un aperçu en direct.
- **Modèles** à insérer :
  - des mentions légales conformes au § 5 DDG
  - une politique de confidentialité adaptée au traitement réel des données par vibeboard (compte, contenus des
    tableaux, cookie de session, journal de sécurité, e-mails, en option Pwned Passwords, droits des personnes concernées)

  Les espaces réservés figurent entre [crochets]. Les modèles ne remplacent pas un conseil juridique.
- Les pages `/impressum` et `/datenschutz` sont accessibles **sans connexion**.
- Elles sont liées sur la page de connexion et d'inscription, dans l'aperçu des tableaux, dans le menu du compte des
  tableaux et dans l'administration.
- Les textes vides ne sont pas publiés ; leurs liens disparaissent alors automatiquement.
- Les textes sont affichés sans HTML. Le balisage saisi apparaît comme texte brut, les liens ne sont autorisés qu'avec http(s),
  mailto et tel.

---

## Accessibilité

Hors de la zone de dessin, vibeboard vise WCAG 2.2 AA dans les thèmes clair et sombre : boîtes de dialogue et menus entièrement utilisables au clavier, focus visible, liens d'évitement, annonces pour lecteurs d'écran et mouvement réduit. Sur un tableau, la *Liste des éléments* propose le contenu sous forme de texte ; un élément choisi se déplace avec les touches fléchées. Le dessin libre et la disposition sur la zone de dessin restent visuels. Les contrôles automatiques avec axe-core sont réussis, mais un test avec de vrais lecteurs d'écran reste à faire.

## Langues

L'interface, les modèles, les messages d'erreur et les e-mails existent en anglais, allemand, espagnol et français.

- La langue suit les paramètres du navigateur (première langue prise en charge) ; sinon, l'anglais s'applique. Il n'y a
  pas de sélection propre dans l'application.
- Les e-mails sont envoyés dans la dernière langue utilisée par la personne destinataire ; les invitations à des
  adresses sans compte, dans la langue de la personne qui invite.
- Les modèles sont créés dans la langue de la personne qui les insère ; les contenus des tableaux ne sont pas traduits.
- Les modèles de mentions légales et de politique de confidentialité sont en allemand, car ils se rapportent au droit
  allemand. L'exploitant est responsable de ces textes et les saisit lui-même sous Administration → Mentions légales.
- Les dictionnaires se trouvent dans `public/i18n/` ; `npm run check:i18n` les vérifie. La langue source dans le code est l'allemand.
  Les documents d'exigences sous `docs/anforderungen/` sont en allemand.

## Protection antivirus des téléversements

- **Ce qui est vérifié :** Chaque fichier téléversé, avant d'être enregistré ou distribué à d'autres :
  - Images par téléversement, glisser-déposer ou presse-papiers
  - Images dans les tableaux importés
  - Vignettes
  - Pièces jointes, images et messages vocaux dans les commentaires, photos de profil, pistes audio et images des paquets de modèles
  - Fichiers SVG pour les packs de formes de l’administration et pour les formes personnelles, gabarits Visio dans leur version d’origine
- **Comment la vérification s'effectue :**
  - Avec ClamAV via le protocole clamd. Dans la configuration Docker, ClamAV s'exécute comme service distinct et met à jour ses
    signatures de lui-même plusieurs fois par jour (`freshclam`).
  - De plus, le contenu du fichier doit correspondre au type d'image indiqué (PNG, JPEG, GIF, WebP, SVG).
- **En cas de détection :**
  - Le fichier n'est pas enregistré et est de nouveau retiré chez la personne qui l'a téléversé ; elle voit un message avec le
    nom de la détection.
  - L'événement figure dans le journal de sécurité.
- **Sans analyseur :**
  - Si aucun analyseur n'est configuré ou s'il est inaccessible, les téléversements sont refusés par défaut. Les deux
    se règlent dans l'administration sous « Sécurité ».
- **Journal :** Chaque résultat d'analyse figure dans le journal de l'application (`[uploads]`, avec résultat, type de
  fichier, taille, hash court, durée et ID utilisateur : jamais le contenu). Les détections, les types de fichier refusés
  et les fichiers acceptés sans analyse lors d'une panne de l'analyseur figurent en plus dans le journal de sécurité.
- **Dans l'administration :** L'état et la date des signatures figurent dans l'aperçu, avec les téléversements bloqués
  et ceux acceptés sans analyse des 30 derniers jours. Si les signatures ont plus de trois jours, un avertissement s'affiche.

## Versions et mises à jour

- **Numéros de version :** vibeboard suit le [versionnage sémantique](https://semver.org/lang/fr/). La version figure dans
  `package.json`, toutes les modifications dans le [CHANGELOG](CHANGELOG.md).
- **Mise à jour automatique au démarrage :** Lorsqu'une nouvelle version est démarrée, elle met elle-même la base de données à jour,
  même sur plusieurs versions :
  1. Un verrou de base de données empêche les mises à jour parallèles de plusieurs instances.
  2. Si des migrations sont en attente, une **sauvegarde** avec `pg_dump` est d'abord créée (Docker : volume `backups`,
     celles des 10 dernières mises à niveau sont conservées). Si elle échoue, la base de données reste inchangée et le démarrage est interrompu.
  3. Les migrations s'exécutent l'une après l'autre, chacune dans sa propre transaction ; une erreur est
     entièrement annulée.
  4. La version, la précédente et la sauvegarde sont consignées dans l'historique des versions (Administration → Aperçu).
- **Protection contre la rétrogradation :** Une version plus ancienne ne démarre pas sur une base de données déjà utilisée par une plus récente.
- **Les tableaux ouverts** reçoivent après une mise à jour l'avis « Recharger ».
- **Mise à jour dans la configuration Docker :** `git pull && docker compose up -d --build`.
- **Restaurer une sauvegarde** remplace tout le contenu actuel de la base de données. Sauvegardez d'abord l'état actuel si vous en
  avez encore besoin.

  ```bash
  docker compose stop app
  docker compose run --rm app node lib/restore.js                            # lister les sauvegardes avant mise à jour
  docker compose run --rm app node lib/restore.js FILE.dump                  # restaurer l'une d'elles
  docker compose run --rm -T app node lib/restore.js - < backup.sql          # ou votre propre sauvegarde
  docker compose up -d                                                       # redémarrer, sauf pour revenir à une version antérieure
  ```

  Ensuite, tout le monde se reconnecte. Pour le reste, c'est l'état de la sauvegarde qui s'applique : vérifiez les comptes bloqués, les mots de passe
  et rôles modifiés ainsi que les partages, jetons d'accès et liens d'invité révoqués depuis.
  Les deux formats de `pg_dump` conviennent. Si le fichier est incomplet ou si une étape échoue, la base de données reste inchangée.
  L'ancien et le nouvel état occupent le disque en même temps. Pour revenir à une version antérieure, restaurez d'abord la sauvegarde
  avec la nouvelle version, puis démarrez à la place l'ancienne
  (`git checkout`, puis `docker compose up -d --build`). Kubernetes : voir [deploy/](deploy/).
  Les versions antérieures à 4.50.0 ne peuvent pas lire les identifiants chiffrés : pour revenir en arrière, restaurez la sauvegarde faite
  avant la mise à jour. Elle contient les identifiants en clair.

---

## Journalisation

- **Niveaux** selon le schéma habituel :

  | Niveau | Contenu |
  |---|---|
  | `fatal` | Erreurs qui mettent fin au fonctionnement (p. ex. échec du démarrage) |
  | `error` | Erreurs que quelqu'un devrait corriger (p. ex. envoi d'e-mails, enregistrement, erreurs serveur inattendues avec stacktrace) |
  | `warn` | Anomalies sans panne (p. ex. mise à jour sans sauvegarde, téléversements refusés, requêtes lentes de plus de 2 s) |
  | `info` | processus importants (démarrage, mises à jour, niveau de journalisation modifié) – **par défaut** |
  | `debug` | en plus chaque requête (méthode, chemin, statut, durée) et les requêtes refusées |
  | `trace` | tout |

- **Réglage :**
  - Via `LOG_LEVEL`, ou dans l'administration sous « Général → Journalisation ».
  - Le réglage dans l'administration s'applique immédiatement et est conservé après les redémarrages.
- **Format :**
  - `LOG_FORMAT=text` produit des lignes lisibles avec horodatage (UTC), niveau, composant et champs.
  - `LOG_FORMAT=json` écrit une ligne JSON par entrée, pour les systèmes de collecte de journaux.
  - Les erreurs et avertissements vont vers stderr, tout le reste vers stdout.
  - Consultation dans la configuration Docker : `docker compose logs -f app`.
- **ID de requête :**
  - Chaque requête reçoit un ID. Il figure dans l'en-tête `X-Request-Id` et dans toutes les entrées du journal de cette requête.
  - En cas d'erreurs serveur, le navigateur reçoit aussi l'ID, afin de pouvoir retrouver une erreur dans le journal.
  - Un proxy placé en amont peut fournir son propre ID.
- **Minimisation des données :**
  - Les mots de passe, jetons, cookies et clés sont masqués automatiquement.
  - Les adresses IP, adresses e-mail, paramètres de requête et contenus des tableaux ne sont pas journalisés.
  - Les événements importants pour la sécurité figurent séparément dans le journal de sécurité de l'administration.

## Sécurité

**Comptes**
- Mots de passe : scrypt avec N=2¹⁷, r=8, p=1 (recommandation OWASP) et sel ; comparaison en temps constant, y compris pour
  des noms d'utilisateur inconnus. Les anciens hashes sont renouvelés automatiquement à la connexion suivante.
- Au plus deux calculs de hash en même temps, afin que des tentatives de connexion massives ne surchargent pas le serveur.
- Limites de débit pour la connexion, l'inscription, les codes à deux facteurs, « Mot de passe oublié » et les e-mails de confirmation.
- Les codes TOTP ne peuvent pas être réutilisés ; les codes de récupération ne sont stockés que sous forme de hash.
- Protection contre l'espionnage des comptes :
  - « Mot de passe oublié » et « Renvoyer l'e-mail de confirmation » répondent toujours de la même façon.
  - Une inscription avec une adresse e-mail déjà utilisée ressemble, vue de l'extérieur, à une inscription normale.
    Le titulaire de l'adresse est informé par e-mail à la place.
- Les liens à usage unique (confirmation, réinitialisation, invitation) sont aléatoires (256 bits), limités dans le temps et utilisables une seule fois.
  Seul leur hash figure dans la base de données.

**Sessions**
- Le cookie de session est `HttpOnly`, `SameSite=Lax` et, sous HTTPS, `Secure` avec le préfixe `__Host-`. Seul un hash
  SHA-256 du jeton figure dans la base de données.
- Les sessions expirent après 30 jours ou après 14 jours sans activité. En option, le serveur déconnecte après une courte période sans saisie, avec un avertissement préalable ; les requêtes en arrière-plan ne comptent pas.
- Le changement de mot de passe, la désactivation et la déconnexion terminent aussi les connexions en direct ouvertes.

**Web**
- Content-Security-Policy stricte : uniquement des scripts propres, pas de scripts en ligne, pas de sources externes, pas
  d'intégration dans des cadres. Seule exception : la page en lecture seule des tableaux intégrés, et uniquement pour les sites autorisés par l'administration.
- Autres en-têtes : HSTS (sous HTTPS), `X-Frame-Options: DENY`, `X-Content-Type-Options`,
  `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`, `Referrer-Policy`, `Permissions-Policy`
  (microphone uniquement pour le site lui-même, pour les visites guidées avec le son ; caméra uniquement sur la page du tableau et seulement si l'administration l'autorise pour les visites guidées ; pas de localisation).
- Protection CSRF : Les appels d'API modifiants nécessitent l'en-tête `X-Vibeboard: 1`.
- Les droits sont vérifiés sur le serveur, pour l'API REST et le canal en temps réel, y compris les droits de
  commentaire, d'animation et d'équipe. Les accès invités sont refusés par toute interface qui ne les autorise pas expressément.
- Les éléments des tableaux sont vérifiés sur le serveur et lors de l'affichage (liste blanche de couleurs, nombres imposés,
  images uniquement intégrées). Aucun balisage ni script ne peut ainsi être injecté.
- Les liens dans les e-mails ne sont construits qu'à partir de l'adresse publique configurée ou d'adresses de cette machine. Un
  en-tête `Host` falsifié ne peut pas les rediriger.
- Délais d'expiration contre les connexions lentes (Slowloris), limites de taille pour les requêtes.

**Exploitation**
- Le conteneur Docker de l'application s'exécute en tant qu'utilisateur normal avec un système de fichiers en lecture seule, sans
  capacités Linux et avec `no-new-privileges`.
- Sans mot de passe de base de données défini, docker-compose ne démarre pas.
- Pour une exploitation sur internet, un reverse proxy avec HTTPS doit être placé en amont (p. ex. Caddy, nginx, Traefik). Définissez alors
  `TRUST_PROXY=1` et `PUBLIC_URL`.
- Le proxy inverse doit accepter les envois volumineux. **Sans indication, nginx refuse tout ce qui dépasse 1 Mo** : définissez-y toujours `client_max_body_size 40m;`. Si vous augmentez la limite pour l'audio et la vidéo (25 Mo par défaut) ou les pièces jointes, augmentez aussi cette valeur et les limites de ClamAV (`StreamMaxLength`, `MaxFileSize`). Les visites avec image de la caméra occupent environ 2,5 Mo par minute et jusqu'à 88 Mo par requête : autorisez pour elles `client_max_body_size 100m;` ou réduisez la durée maximale des enregistrements. L'envoi demande une connexion d'au moins 1,3 Mbit/s.

### Adresses IP réelles dans le journal

Si le journal indique pour tous les accès la même adresse privée, comme `172.20.0.1`, vibeboard ne voit pas l'adresse
des utilisateurs, mais celle du réseau Docker (passerelle). Cela se produit lorsque

- un **reverse proxy sur l'hôte** (nginx, Caddy, Apache) redirige vers `localhost:3000` : Docker transmet alors la
  connexion via son processus auxiliaire `docker-proxy`, ou
- des utilisateurs accèdent en **IPv6** ou depuis le serveur lui-même : cela passe aussi par `docker-proxy`.

Solution :

1. **Avec reverse proxy (recommandé) :** Le proxy doit définir l'en-tête `X-Forwarded-For` (Caddy et Traefik le font
   d'eux-mêmes ; avec nginx, `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;` et
   `proxy_set_header X-Forwarded-Proto $scheme;`). Dans le `.env`, définir ensuite `TRUST_PROXY=1`.
   Important : Le port de l'application ne doit alors être accessible **que pour le proxy**, sinon des appelants pourraient définir
   eux-mêmes l'en-tête et simuler une fausse adresse. Pour cela, définissez dans le `.env` `PORT=127.0.0.1:3000` :
   docker-compose ne publie alors le port que sur l'hôte lui-même.
2. **Sans reverse proxy :** Pour les accès IPv4 depuis l'extérieur, vibeboard voit l'adresse réelle si Docker n'utilise pas
   le `docker-proxy` : saisissez `{ "userland-proxy": false }` dans `/etc/docker/daemon.json` et redémarrez Docker.
   Pour IPv6, le réseau Docker doit prendre en charge IPv6, sinon il ne reste que le reverse proxy.

L'administration (aperçu) affiche un avis si votre propre requête arrive avec une adresse de passerelle Docker ou avec
`X-Forwarded-For` mais sans `TRUST_PROXY`.

## Stockage des données et confidentialité

Toutes les données se trouvent dans votre propre base de données PostgreSQL :

| Table | Contenu |
|---------|--------|
| `users` | Comptes avec rôle, statut, moment de confirmation, hash du mot de passe, clé à deux facteurs, codes de récupération hachés |
| `sessions` | Sessions de connexion (hash du jeton, appareil, adresse IP, dernière activité) |
| `tokens` | Liens à usage unique pour la confirmation, l'invitation et la réinitialisation du mot de passe (uniquement sous forme de hash) |
| `audit_log` | Journal de sécurité, conservé 12 mois |
| `settings` | Paramètres de l'instance, y compris l'accès SMTP |
| `boards`, `board_members`, `board_visits` | Tableaux, partages, tableaux ouverts récemment (pour « depuis votre dernière visite ») |
| `board_cleanup` | Tableaux marqués pour le nettoyage, depuis quand et quels propriétaires ont été prévenus |
| `elements` | Un enregistrement par élément de tableau ; les images sont intégrées en taille réduite |
| `board_versions` | États enregistrés des tableaux |
| `notifications` | Notifications (mention, réponse, attribution), conservées 90 jours |
| `board_activity` | Historique d'activité, résumé, 90 jours ou au plus 2000 entrées par tableau |
| `guest_links` | Liens invités (uniquement sous forme de hash) avec rôle et expiration ; les accès invités sont des comptes avec le rôle `guest` |
| `board_embeds` | Intégrations d’un tableau ou d’un cadre (uniquement sous forme de hash) avec expiration |
| `display_codes`, `board_displays` | Codes des écrans en attente et écrans associés (uniquement sous forme de hash) avec expiration |
| `element_owners` | À quel invité appartient une note ; supprimé avec l’accès invité |
| `anon_deleted` | Notes anonymes supprimées, pour qu’annuler les garde anonymes après un redémarrage |
| `server_secrets` | Secret généré par le serveur pour vérifier les identifiants d’éléments ; créé au premier démarrage |
| `shape_packs`, `shape_pack_icons` | Packs de formes personnalisés : nom, origine et mention de licence, dessins nettoyés (jamais le fichier téléversé) |
| `own_shape_packs`, `own_shapes` | Formes personnelles de personnes et d’équipes : nom, origine, dessins nettoyés |
| `tool_presets` | Préréglages d’outils d’une personne |
| `reviews`, `review_people`, `review_rounds`, `review_round_people` | Vérifications, personnes chargées de la relecture et leurs décisions, tours précédents avec motifs |
| `board_classes` | Niveaux de confidentialité : nom, couleur, hiérarchie, limites |
| `board_news` | Messages d’état des tableaux avec leur auteur |
| `teams`, `team_members`, `folders`, `folder_boards` | Équipes, adhésions, dossiers |
| `workspaces`, `workspace_sections`, `workspace_boards`, `workspace_members` | Espaces de travail : aperçu, sections, membres, tableaux |
| `synced_areas` | Copies synchronisées : quelle partie de quel tableau une copie affiche, sans contenu |
| `board_recordings` | Visites guidées enregistrées avec piste temporelle et piste audio ou caméra facultative |
| `team_invitations`, `pending_invites` | Invitations en attente dans des équipes ou à des adresses sans compte (adresse, rôle, personne qui invite ; 30 jours au maximum) |
| `team_domains`, `team_links`, `team_left` | Domaines d’e-mail et liens d’invitation (uniquement sous forme de hash) des équipes ; qui est parti, afin que personne ne soit réintégré automatiquement |
| `board_files` | Pièces jointes (contenu, nom, type, taille, aperçu PDF) ; supprimées après 7 jours sans référence |
| `board_polls` | Résultats des sondages rapides (uniquement les totaux, pas de voix individuelles) |
| `user_templates` | Modèles personnels et d'équipe |
| `area_templates` | Modèles pour des espaces entiers (plusieurs tableaux chacun) |
| `template_links` | Liens de modèle des tableaux (uniquement sous forme de hash) avec expiration et nombre de copies |
| `webhooks` | Connexions aux messageries (adresse, format, événements, dernier statut) |
| `board_chat`, `board_chat_reactions`, `board_chat_reads` | Chat du tableau : messages, réactions, position de lecture par personne |
| `api_tokens` | Jetons d’accès personnels pour l’API (uniquement sous forme de hash) avec nom, portée, expiration et dernière utilisation |
| `api_replays` | Requêtes répétées à l’API : hashs de la clé et du contenu, et identifiant de l’élément créé ; supprimées après environ 24 heures |
| `board_favorites` | Quels tableaux une personne a marqués d’une étoile |
| `comment_images` | Images et messages vocaux des commentaires ; supprimées après 7 jours sans référence |
| `comment_follows` | Quels fils de commentaires une personne suit |
| `comment_marks` | Fils qu’une personne a épinglés ou marqués comme non lus |
| `user_avatars` | Photos de profil |
| `board_follows` | Qui suit les modifications de quel tableau |
| `link_unlocks` | Qui a saisi le mot de passe d’un lien protégé, et quand |
| `deleted_elements` | Éléments supprimés pouvant être restaurés ; même délai que la corbeille, au plus 500 par tableau |
| `slide_notes` | Notes du présentateur par cadre, lisibles uniquement par les personnes qui peuvent modifier le tableau |
| `board_notes` | Notes sur l’ensemble du tableau |
| `cloud_servers`, `cloud_accounts` | Serveurs Nextcloud et WebDAV enregistrés par l’administration et identifiants de chaque personne, chiffrés avec `CREDENTIALS_KEY` |
| `cloud_revokes` | Mots de passe d’application encore à révoquer dans Nextcloud, chiffrés ; supprimés après 7 jours au plus |
| `unfinished_copies` | Copies d’un dossier en cours ; le prochain démarrage met ce qui reste à la corbeille |
| `announcements`, `announcement_teams`, `announcement_seen` | Annonces de l’administration, équipes concernées et personnes qui les ont masquées |
| `due_told` | Tâches à échéance déjà rappelées à une personne (sans contenu) |
| `legal_holds`, `legal_hold_boards`, `legal_archive` | Conservations légales, tableaux concernés et copies de ce qui y a été supprimé entre-temps |

- Il n'y a de connexions sortantes que vers le serveur de messagerie configuré et, si elle est activée, vers l'API Pwned Passwords et
  vers les webhooks configurés par les utilisateurs et vers les adresses web collées (aperçus de liens et insertion de fichiers, adresses publiques
  uniquement) et vers Pixabay pour la recherche d'images, ainsi que vers les serveurs Nextcloud et WebDAV et le service d’IA enregistrés par l’administration. Si des hôtes sont autorisés pour les contenus intégrés, le navigateur s'y connecte directement, mais seulement après un clic.
- Dans le navigateur, vibeboard ne stocke que des paramètres d'affichage (zoom, une copie de l'apparence choisie, options d'outils) dans le `localStorage` ;
  le service worker de l'application installable conserve l'interface et les scripts pour le mode hors ligne (pas de données de tableaux).
- Le dépôt ne contient aucune donnée d'utilisateurs : `data/`, `.env` et les fichiers de base de données sont exclus dans `.gitignore`.

---

## Mise à jour des dépendances

Dependabot surveille les paquets npm, GitHub Actions et l'image de base Docker. Les mises à jour de sécurité arrivent immédiatement ; les autres attendent sept jours, afin qu'une version compromise puisse être découverte avant. Les mises à jour patch et minor sont intégrées automatiquement si tous les contrôles réussissent ; les majeures nécessitent une relecture. Elles n'atteignent votre serveur qu'au prochain `git pull` suivi d'une reconstruction. Les autres images s'obtiennent avec `docker compose pull`. Elles suivent des étiquettes mobiles ; pour figer une version, indiquez son digest (`nom@sha256:…`).

## Exigences et contribution

- [docs/anforderungen](docs/anforderungen/README.md) décrit toutes les fonctionnalités sous forme d'exigences avec des ID permanents
  et des critères d'acceptation (les documents d'exigences sont en allemand).
- [CONTRIBUTING.md](CONTRIBUTING.md) définit ce qui accompagne chaque nouvelle fonctionnalité :
  - Compléter l'exigence
  - Augmenter la version
  - Compléter le CHANGELOG
  - Migration plus test de mise à jour

---

## Architecture

```
server.js              HTTP-Server, Seiten-Routing, Sicherheits-Header, CSRF-Schutz, Timeouts
lib/
  db.js                PostgreSQL-Pool, Schema-Migrationen
  auth.js              Kennwort-Hashes, Sessions, Einmal-Tokens, Zwei-Faktor-Tickets, Rate-Limits
  password.js          Kennwortrichtlinie (Länge, Listen, Muster, optional HIBP)
  email.js             E-Mail-Prüfung, Wegwerf-Domains, Sperr-/Erlaubnislisten
  totp.js              Zeitbasierte Einmalcodes (RFC 6238), Wiederherstellungscodes
  audit.js             Sicherheitsprotokoll
  audit-search.js      Sicherheitsprotokoll durchsuchen und als CSV-Datei ausgeben
  announcements.js     Ankündigungen der Administration
  version.js           Versionsverwaltung, automatisches Upgrade, Sicherung, Downgrade-Schutz
  virusscan.js         ClamAV-Anbindung (clamd), Dateityp-Prüfung
  uploads.js           Prüfrichtlinie für hochgeladene Dateien
  boards.js            Zugriffsrechte, Board-Cache, verzögertes Speichern, Echtzeit-Räume, Long-Polling,
                       privater Modus, Schätzrunden, Versionen, Moderation
  comments.js          Kommentar-Operationen (Autorschaft, Erwähnungen, Zuweisung)
  comment-images.js    Bilder und Sprachnachrichten in Kommentaren (Prüfung, Grenzen, Aufräumen)
  board-follows.js     Änderungen an Boards abonnieren und gebündelt melden
  comment-follows.js   Kommentar-Threads folgen
  comment-marks.js     Angeheftete und als ungelesen gemerkte Threads
  text-mentions.js     @Name in Elementen
  follow-next.js       Folgen über den Boardwechsel hinweg
  profiles.js          Profilbild und Kurzbeschreibung
  review-content.js    Geprüfter Inhalt: Fingerabdruck und Sperre
  notify.js            Benachrichtigungen (Glocke, live, E-Mail)
  activity.js          Aktivitätsverlauf (zusammengefasst)
  deleted-elements.js  Gelöschte Elemente aufbewahren und wiederherstellen
  link-policy.js       Vorgaben für Link-Freigaben: höchste Stufe, Ablauf ohne Nutzung
  slide-notes.js       Sprechernotizen zu Frames
  board-notes.js       Notizen zum ganzen Board
  search.js            Suche in den Inhalten aller zugänglichen Boards
  guests.js            Gastlinks und Gastzugänge
  embeds.js            Einbettungen: Verwalten und Inhalt für fremde Seiten
  displays.js          Boards auf Displays: Code, Kopplung, Prüfung bei jedem Abruf
  conference.js        Konferenzadresse eines Boards
  teams.js             Teams und Ordner
  workspaces.js, workspace-access.js  Arbeitsbereiche und ihre Wirkung auf die Rechte an Boards
  synced.js, synced-watch.js  Synchronisierte Kopien: Rechte und Inhalt je Person, Meldung bei Änderungen
  ai.js, ai-provider.js  KI-Funktionen: Rechte, Inhalt und Prüfung der Antwort; Abrufe an den eingetragenen Dienst
  team-join.js         Teams nach Domain und Einladungslinks für Teams
  board-bulk.js, board-info.js, folder-copy.js  Sammelaktionen, Beschreibung und Status, Ordner duplizieren
  template-links.js    Vorlagenlinks (eigene Kopie eines Boards per Link)
  area-templates.js, board-links.js, copy-jobs.js  Vorlagen für ganze Bereiche, Verweise zwischen Boards, lange Vorgänge
  template-package.js, template-package-worker.js  Vorlagenpakete ausgeben und einlesen
  side-process.js      Rechnen mit fremden Daten in einem eigenen Prozess mit Speicher- und Zeitgrenze
  send-stored.js, gate.js  Dateien stückweise ausliefern, gleichzeitige Vorgänge begrenzen
  budget.js            Vorrat an Arbeitsspeicher für Anfragen und Antworten, je Person und gesamt
  branding.js          Erscheinungsbild: Logo, Kopfzeile, Willkommenstext, Hilfe-Link
  recordings.js        Aufgezeichnete Rundgänge (webm.js: Kamerabild und Ton neu verpacken und kürzen)
  sanitize.js          Prüfung von Board-Elementen
  settings.js          Einstellungen der Instanz
  mail.js              E-Mail-Versand
  setup.js             Admin aus Umgebungsvariablen, Import alter Boards, Aufräumen
  routes/              REST-API: auth.js, boards.js, collab.js, admin.js, legal.js
  data/                Liste der Wegwerf-Domains und häufigen Kennwörter
scripts/test-upgrade.js  Upgrade-Test für Datenbank-Migrationen (npm run test:upgrade)
docs/anforderungen/      Anforderungsdokumente
public/
  auth.html            Anmelden, Registrieren, Bestätigen, Kennwort  → js/auth.js
  legal.html           Impressum, Datenschutzerklärung (öffentlich)  → js/legal.js, js/markdown.js
  index.html           Board-Übersicht                               → js/dashboard.js, js/notifications.js
  guest.html           Beitritt per Gastlink                         → js/guest.js
  join.html            Beitritt zu einem Team per Link               → js/join.js
  use.html             Kopie über einen Vorlagenlink                 → js/use.js
  embed.html           Eingebettetes Board, nur ansehen              → js/embed.js
  display.html         Board auf einem Display, nur ansehen          → js/display.js (Betrachter: board-viewer.js)
  board.html           Board-Editor                                  → js/main.js (core, ui, collab, render, sync, …)
                       teamwork.js (privater Modus, Schätzrunde), planning.js (Aufgaben, Versionen, CSV-Import),
                       moderation.js, activity.js, recording.js, recording-camera.js, notifications.js, banners.js (Arbeiten im Team),
                       diagram-parse.js / diagram-text.js (Diagramm aus Text), highlight.js (Code-Blöcke),
                       templates.js / templates-tech.js / templates-diagrams.js / template-kit.js (Vorlagen)
  admin.html           Administration                                → js/admin.js
```

**Temps réel :**
- Chaque client reçoit les modifications via Server-Sent Events (`/api/boards/:id/events`) et envoie les siennes
  regroupées par POST.
- Si aucun message d'accueil n'arrive via le flux en 4 secondes, le client utilise le long polling
  (`/api/boards/:id/poll`). Pour les tests, cela peut être imposé avec `?transport=poll`.
- Le serveur garde les tableaux actifs en mémoire, distribue immédiatement les modifications et les écrit de façon groupée dans la
  base de données.
- Si deux personnes modifient en même temps des propriétés différentes du même élément, les deux modifications sont conservées.
  Pour la même propriété, la dernière l'emporte. Le texte saisi à plusieurs est fusionné, les tableaux sont rapprochés cellule par cellule, les commentaires via des opérations propres (le serveur ajoute l'auteur et l'heure).

---

## Licence

vibeboard est placé sous la [licence MIT](LICENSE).

Exceptions et contenus de tiers, détails dans [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) :

- **Business Model Canvas** : adaptation du « Business Model Canvas » de Strategyzer AG (strategyzer.com), sous licence
  [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/).
- **Icônes générales** : [Tabler Icons](https://tabler.io/icons) de Paweł Kuna, paquet npm `@tabler/icons` 3.50.0, [licence MIT](public/vendor/icons/LICENSE). Les logos de marques du jeu ne sont pas inclus.
- **Icônes Kubernetes** : [Kubernetes Icons Set](https://github.com/kubernetes/community/tree/main/icons) de The Kubernetes Authors, [licence Apache 2.0](public/vendor/symbols/LICENSE-APACHE-2.0). Le logo Kubernetes n’est pas inclus.
- **Informatique et technique** : [icônes IBM Carbon](https://github.com/carbon-design-system/carbon/tree/main/packages/icons), paquet npm `@carbon/icons` 11.91.0, [licence Apache 2.0](public/vendor/symbols/LICENSE-APACHE-2.0). Les produits IBM et les logos de tiers ne sont pas inclus.
- **Affinity** : [symboles réseau](https://github.com/ecceman/affinity) d’ecceman, domaine public ([Unlicense](public/vendor/symbols/LICENSE-UNLICENSE)).
- **Red Hat** : [Red Hat Icons](https://github.com/RedHat-UX/red-hat-icons) 2.3.1 de Red Hat, Inc., [CC BY 4.0](public/vendor/symbols/LICENSE-CC-BY-4.0). Sélection avec des noms traduits. Le logo Red Hat n’est pas inclus. vibeboard n’est pas affilié à Red Hat.
- **Cisco** : [Network Topology Icons](https://www.cisco.com/c/en/us/about/brand-center/network-topology-icons.html), © Cisco Systems, Inc. Utilisables sans modification et uniquement dans des schémas réseau, voir les [conditions d’utilisation de Cisco](https://www.cisco.com/c/en/us/about/brand-center/copyright-use.html). Elles ne sont pas couvertes par la licence MIT. vibeboard n’est pas affilié à Cisco.
- **Symboles électriques et de génie des procédés** : dessinés pour vibeboard selon la CEI 60617 et l’ISO 10628-2, MIT comme vibeboard.
- **Lean Canvas** : adaptation du « Lean Canvas » d'Ash Maurya (leanstack.com), fondé sur le Business Model Canvas,
  sous licence [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/).
- **Icônes** : en partie issues de ou d'après [Lucide](https://lucide.dev) (ISC) et [Feather](https://feathericons.com) (MIT).
- **Domaines jetables** : [disposable-email-domains](https://github.com/disposable-email-domains/disposable-email-domains) (CC0).
- **Mots de passe courants** : [SecLists](https://github.com/danielmiessler/SecLists) (MIT).

Les noms de produits et de méthodes mentionnés (p. ex. Jira, Azure DevOps, Excel, Microsoft Teams, Slack, Mattermost, Rocket.Chat,
Matrix, Kubernetes, Mermaid, PlantUML, UML, BPMN, Nextcloud, Visio) appartiennent à leurs titulaires respectifs et ne servent qu'à la description ; cela n'implique
aucun lien ni aucune approbation. vibeboard est un projet open source indépendant, sans lien avec Vibe, Inc. ni avec
ses produits. Il n'y a aucune garantie ; voir [LICENSE](LICENSE).
