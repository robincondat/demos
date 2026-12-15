# Organisation des plateformes

Le projet reste un site statique, servi depuis `docs/`. Les URL des plateformes
(`tds/fourier/`, `tim/couleurs/`, etc.) restent stables.

Les menus burger TIM et TDS sont activés uniquement par le parcours depuis
l’accueil ou un autre menu de la même matière. `shared/scripts/navigation-context.js` transmet un contexte
à usage unique via `sessionStorage` (destination vérifiée, expiration de 30 s),
puis le conserve dans `history.state` pour le rafraîchissement et les retours.
Les URL restent sans paramètre ; chaque matière possède son propre contexte.

```text
shared/                 # Commun à plusieurs matières
  components/           # Header de cours et menu burger des plateformes
  styles/               # Base, thème, header, accueil et navigation
  tests/                # Vérifications transversales
tds/
  index.html            # Menu des huit plateformes TDS dans l’ordre des TDM
  home.css              # Thème vert de l’accueil, mise en page partagée avec TIM
  shared/
    scripts/            # Signaux, courbes Canvas, runtime worker et lecture WAV
    compute/            # Évaluation, FFT et convolution réutilisables (Python)
    styles/             # Présentation commune des plateformes TDS
    tests/              # Tests du socle TDS
  fourier/              # Interface, calculs et tests spécifiques
  tfd/                  # Durée d’observation, zero-padding et fenêtres spectrales
  convolution/
  correlation/
  signaux/              # Création et superposition temporelle sans FFT
  filtrage/             # Filtres idéaux par masque RFFT/IRFFT
  filtrage-reel/        # RIF/RII causaux : filtre, entrée et sortie
  numerisation/         # Ré-échantillonnage et quantification, comparaison avant/après
tim/
  index.html            # Menu des plateformes dans l’ordre des TDM, hors Médical et Empreintes
  home.css              # Présentation de l’accueil
  shared/
    compute/            # Modèle des images scientifiques et adaptations de buffers
    scripts/            # Chargement d'images, navigation, menu des plateformes et analyse
    styles/             # Visualiseurs d'images
  contours/
  filtrage/
  morphologie/
  couleurs/
  histogrammes/
  backprojection/       # Histogrammes H/S, ROI et segmentation de l’examen blanc
  resolution/           # Échantillonnage spatial et réduction des niveaux/couleurs
  coins/                # Harris, Shi-Tomasi, étapes et affinage subpixel
  medical/              # Galerie de coupes NIfTI, fenêtrage et segmentation du TP
  empreintes/           # Galerie FBI, minuties et matching du TDM9 (worker Python)

auto/
  shared/
    compute/            # Fonctions de transfert rationnelles et réponses continues
    scripts/            # Définitions, éditeurs, analyse et curseurs de mesure
    styles/             # Thème rouge, présentation commune avec les courbes TDS
    tests/              # Vérifications analytiques des réponses temporelles
  premier-ordre/        # H(s), entrées indicielle, impulsionnelle et personnalisée
```

Un composant reste au niveau le plus proche de ses utilisateurs. Un nouveau
composant spécifique n'est partagé que lorsqu'un besoin commun concret apparaît.
La saisie de H(s) possède sa fenêtre dédiée ; x(t) utilise l’éditeur complet
TDS (cas, périodicité, catalogue et coloration), enrichi des raccourcis de
réponse indicielle et impulsionnelle. La coloration accepte un analyseur de
jetons spécifique pour distinguer la variable de Laplace s des paramètres.
Les courbes et le runtime scientifique sont également communs à TDS.
Dans Auto, `definitions.js` analyse H(s) et identifie les entrées standard ;
`transfer-editor.js` et `input-editor.js` isolent les brouillons des éditeurs
de l'état validé. `analysis-view.js` affiche les pôles et performances.
`reading-tools.js` gère les curseurs, avec ses styles dans `cursors.css`.
`system-diagram.js` dessine le schéma-blocs en SVG (connexions, sommateur,
retour unitaire). Les équations restent des éléments HTML/KaTeX intégrés
au SVG ; sur petit écran, seul le schéma peut défiler horizontalement.
`sidebar.js` permet d'ouvrir indépendamment les sections de paramètres et ajuste les
formules à la largeur disponible, y compris après ouverture ou redimensionnement.
`frequency-view.js` affiche Bode (gain en dB et phase en degrés, pulsations
logarithmiques en rad/s) et Black. Ces vues utilisent les échantillons de
`control.frequency_response`, calculés dès que H(s) est défini, indépendamment
de x(t). Les deux tracés de Bode partagent navigation et repère de survol.
Le tracé de Black conserve l'ordre des pulsations, même si la phase n'est pas
monotone ; le survol cherche le point le plus proche dans le plan du diagramme.
Le fichier de plateforme `app.js` coordonne l'état, les demandes de calcul
et les vues ; les éditeurs notifient leurs validations par callbacks.
Le correcteur C(s) est facultatif et absent au chargement comme après une
réinitialisation. Son éditeur réutilise celui de H(s), avec des préréglages P,
I, PI, avance de phase et PID à dérivée filtrée (`correctors.js`). Les paramètres
de H et C restent indépendants. Si C est défini, le moteur renvoie les résultats
sans correction et un résultat `corrected` pour C(s)H(s), bouclé ensuite si BF
est sélectionné. Les cases de comparaison filtrent les vues sans recalcul.
Les couleurs de configuration sont communes au temporel, à Bode, Black et aux
pôles ; les performances présentent une colonne par configuration visible.
`saved-settings.js` mémorise des copies indépendantes des expressions et paramètres
de H et C, avec nom, couleur et visibilité. Ces copies restent en mémoire pendant
la session et sont effacées par la réinitialisation. Elles partagent x(t), la
durée, l'échantillonnage et le bouclage courants. Le moteur renvoie leurs analyses
et réponses dans `saved`, avec une erreur isolée si un réglage échoue. Le rappel
d'une copie restaure H et C sans modifier l'entrée ni le bouclage.
Le calcul des systèmes reste dans `auto/shared/compute/responses.py` :
le champ `loop` sélectionne H(s) (`open`, valeur par défaut) ou son retour
unitaire négatif H(s)/(1+H(s)) (`closed`, via `control.feedback`). Toutes les
analyses et réponses portent sur le système sélectionné ; le schéma et la
formule indiquent le bouclage affiché. La saisie H(s) reste celle du procédé.
Le menu choisit uniquement la vue, dont le schéma-blocs. La sélection BO/BF
se trouve dans la barre commune en haut de la zone principale, avec la boucle
ouverte par défaut. Toutes les vues, Black compris,
suivent ce choix. Un changement de bouclage invalide le calcul précédent et
actualise le schéma ; un changement de vue réutilise les résultats disponibles.
expressions rationnelles analysées par AST, puis `control.tf`, `step_response`,
`impulse_response` et `forced_response`, à état initial nul. Le worker Auto
charge `control==0.10.2` via micropip et ses dépendances NumPy/SciPy/Matplotlib
via Pyodide. Aucun tracé Matplotlib n’est utilisé : les courbes restent en Canvas.
Ces dépendances supplémentaires ne sont pas chargées par les workers TDS.
Les outils de lecture temporelle Auto sont dans `auto/shared/scripts/reading-tools.js`.
Les curseurs de mesure sont ajoutés à la demande depuis l’en-tête : temps ou amplitude de x(t)/y(t). Les intersections sont interpolées sur les échantillons originaux et les guides restent visibles lors du zoom. Le survol conserve uniquement le repère vertical habituel.
L’analyse de H(s) calcule ses pôles et les performances via `step_info`, avec
un seuil de stabilisation de 5 % et une montée de 10 à 90 %, indépendamment
de l’entrée x(t). Les systèmes non asymptotiquement stables n’affichent pas
de performances indicielles ; le plan des pôles reste disponible.
Les dossiers `tests/` ou `components/` d'une matière peuvent être ajoutés au besoin.

## Dépendances

- Une plateforme utilise ses propres modules, le partagé de sa matière et le global.
- Le partagé d'une matière peut utiliser le global, jamais une plateforme ni une autre matière.
- Le partagé global ne dépend d'aucune matière.
- Les calculs et choix pédagogiques spécifiques restent dans les plateformes.

Les calculs TDS sont exécutés dans des workers Pyodide (Python, NumPy et SciPy).
Les plateformes appellent les fonctions scientifiques partagées et définissent
leurs propres options et visualisations.
Les conventions scientifiques sont regroupées dans [tds/README.md](tds/README.md).

Le socle TIM représente une image par `width`, `height`, `channels`, `data`
(tableau typé), `colorSpace` et `range` (plage théorique facultative).
Les pixels scientifiques restent distincts du rendu noir/blanc du Canvas.
Les buffers sont empruntés par défaut ; l'adaptation depuis OpenCV copie les
pixels par défaut pour qu'ils restent valides après libération de la matrice.
Histogrammes utilise ce format. Les autres plateformes conservent pour l'instant
leurs matrices OpenCV, acceptées par l'analyse commune via un adaptateur.
Le chargement d'OpenCV.js est centralisé dans `tim/shared/scripts/opencv-runtime.js`,
avec une version fixée à 4.13.0. Filtrage, Contours et Morphologie le chargent au
démarrage ; Couleurs uniquement pour les conversions qui le nécessitent.
Histogrammes charge OpenCV uniquement pour CLAHE. Le chargeur partage une seule tentative
par page, traite les erreurs et permet de réessayer après un échec.
Les cinq plateformes utilisent le visualiseur configurable de `viewer.js`.
Le même calcul d'histogramme et le même rendu servent aux formats compacts et
agrandis ; le rendu gère aussi les valeurs au survol et les plages comme H (0–180).
Les informations et valeurs de pixels sont centralisées dans `image-information.js`.
Couleurs garde l'orchestration des vues 3D et la préférence de synchronisation ;
Morphologie conserve ses informations binaires et n'ajoute pas d'histogrammes.
Les opérations scientifiques TIM sont dans `tim/shared/compute/` : LUT et seuils,
filtres spatiaux, morphologie, contours, conversions et sélection de couleurs,
réduction/reconstruction. Les opérations natives prennent un runtime OpenCV
optionnel (par défaut le runtime chargé dans la page) et renvoient des matrices
dont l'appelant assure la libération. Les adaptateurs locaux ne gardent que les
entrées/sorties Canvas et les choix de présentation. Les conventions d'arrondi
existantes sont préservées, notamment la conversion en gris OpenCV en Morphologie.

Le contrôleur `tim/shared/scripts/image-application.js` orchestre les cinq
plateformes : décodage dans un Canvas temporaire, calculs temporisés, rendu,
état de traitement et erreurs. Un nouveau chargement invalide les anciens
résultats ; les conversions asynchrones vérifient leur validité avant publication.
Le rendu possède une file indépendante pour ne pas interrompre une conversion.
Les paramètres, messages et libérations de matrices restent dans les interfaces.
Les calculs TIM restent exécutés dans la page ; ce contrôleur n'introduit pas
de workers.

Les panneaux HTML TIM sont construits par `image-components.js`, à partir de
`template[data-tim-component]` placés dans chaque page. L'application appelle
`mountImageComponents()` avant de récupérer les éléments du DOM. Les emplacements
restent locaux ; les variantes configurent les libellés, les grands histogrammes,
la synchronisation et les contenus spécifiques (sélecteurs et nuages de points).
Les contenus des slots proviennent uniquement du HTML de la plateforme.
`display-controls.js` partage la validation et les plages d'affichage ;
`opencv-image.js` prépare les matrices et leur rendu en conservant les arrondis
OpenCV. Les matrices retournées appartiennent à l'appelant.
`image-actions.js` regroupe l'export PNG, le suivi du curseur et l'aperçu des bords.
Leurs styles sont regroupés dans `tim/shared/styles/image-viewer.css` ; les styles
locaux conservent les dispositions et composants propres à chaque démonstration.

La détection de coins est dans `tim/shared/compute/corners.js` : Harris et
Shi-Tomasi suivent la chaîne pédagogique du TP : Sobel normalisé, moyenne des
produits, score, seuillage, maxima locaux 3 × 3 puis sélection gloutonne par
distance euclidienne. Les filtrages utilisent OpenCV en double précision ;
le NMS conserve des étapes intermédiaires indépendantes de l’affinage.
Les cartes renvoyées possèdent leurs propres
buffers, après libération des matrices OpenCV. `corner-refinement.js` implémente
l'affinage par orthogonalité des gradients, absent du build OpenCV.js utilisé.

## Lancement local

`tim/medical/` utilise `nifti.js` (NIfTI-1 2D, gzip, calibration des intensités)
et `medical.js` (fenêtrage, contours pulmonaires et masque des vaisseaux).
Les calculs conservent les intensités du scan ; l’affichage et ses superpositions
restent indépendants. Les paramètres sont communs à la galerie, avec calcul à la
demande et un résultat en cache par coupe. Les espacements sans unité peuvent
être interprétés en mm pour les données du TP, via une option explicite.

Depuis `docs/`, servir les fichiers en HTTP, puis ouvrir la plateforme souhaitée :

```sh
python -m http.server 8000
```

Par exemple : `http://localhost:8000/tds/fourier/`.
Les bibliothèques CDN nécessitent un accès Internet lors de leur chargement.

## Versions des assets

Les versions des assets locaux TDS sont synchronisées à partir de
`tds/assets-version.json`. Après une modification destinée à être publiée,
exécuter `node tds/update-assets.mjs NOUVELLE_VERSION` depuis `docs/`.
Sans argument, le script réapplique la version enregistrée. Il n'ajoute aucune
étape de build au site statique et ne touche pas TIM ni aux versions des CDN.

## Vérifications

Depuis `docs/`, avec Node.js et Python (NumPy et SciPy pour les tests scientifiques) :

```sh
node --test shared/tests/*.test.mjs tds/shared/tests/*.test.mjs tds/convolution/tests/*.test.mjs tim/shared/tests/*.test.mjs tim/couleurs/tests/*.test.mjs
python -B -m unittest discover -s tds/shared/tests
python -B -m unittest discover -s tds/convolution/tests
```

Les tests transversaux vérifient les
chemins des pages, des imports JavaScript, des feuilles CSS et des workers.
