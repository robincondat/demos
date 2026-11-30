# Conventions des plateformes TDS

Les plateformes sont accessibles dans `signaux/`, `fourier/`, `convolution/`,
`correlation/`, `filtrage/`, `numerisation/` et `tfd/`. Le lancement local, les tests et la mise à jour des
assets sont décrits dans [ARCHITECTURE.md](../ARCHITECTURE.md).

## Signaux et WAV

Les signaux sont définis par une équation ou un WAV. L'axe temporel est commun :
`début + indice / fe`, sur l'intervalle demi-ouvert `[début, fin[`.
Les références à des signaux précédents sont réévaluées sur l'axe du signal qui
les utilise et valent zéro hors de leur intervalle de définition.
Le Dirac discret a une hauteur de 1, indépendante de la fréquence d'échantillonnage.

Les WAV conservent leurs amplitudes natives : un PCM 16 bits reste à son échelle
entière, sans normalisation automatique. Les calculs utilisent des flottants
64 bits ; les canaux sont moyennés en mono après conversion en flottants.
La fréquence native reste distincte de celle demandée par l'utilisateur.
L'évaluation interpole linéairement les échantillons WAV et prolonge par zéro.

Convolution et Corrélation estiment la mémoire nécessaire aux entrées, à la sortie
complète et aux tampons. Au-delà de 512 Mio estimés, un avertissement permet de
continuer ou d'annuler. Cette estimation ne couvre pas toute la mémoire du navigateur.

## Fourier

La FFT est bilatérale et centrée. La RFFT ne conserve que les fréquences positives
et la fréquence nulle. Les amplitudes sont divisées par le nombre N d'échantillons.
Pour la RFFT, elles sont ensuite doublées, sauf à 0 Hz et à Nyquist (`fe/2`) lorsque
N est pair. La résolution fréquentielle vaut `fe/N` et les phases sont en radians.

## TFD et fenêtrage

`tfd/` utilise une FFT bilatérale centrée pour calculer la TFD. Pour L inférieur
à N, les L premiers échantillons sont conservés avant d'appliquer la fenêtre.
Pour L supérieur à N, les zéros sont ajoutés après fenêtrage. Les fenêtres
symétriques sont celles de NumPy : `hanning`, `hamming` et `blackman`.
Les amplitudes sont divisées par la somme de la fenêtre : la compensation du
gain moyen est toujours appliquée. Sans fenêtrage supplémentaire, cette somme
est le nombre d'échantillons conservés. L est remis à N lorsque la définition
ou les paramètres du signal changent ; il reste modifiable manuellement.
Le pas fréquentiel fe/L reste distinct de l'échelle de résolution liée à la
durée d'observation. Le signal traité conserve sa couleur lors du prolongement
par zéros ; une zone colorée distingue les échantillons ajoutés.
Les tracés de cette plateforme relient les échantillons et superposent les points.
Au survol, chaque série affiche son propre temps ou sa
propre fréquence d'échantillon, même lorsque les deux grilles diffèrent.
Le curseur s'accroche à l'abscisse d'échantillon la plus proche parmi les séries
originale et traitée affichées. Avec L=N et une fenêtre rectangulaire, seul
le signal original est tracé.

## Numérisation

Les traitements sont indépendants et désactivés au chargement. Lorsqu'ils sont
combinés, le ré-échantillonnage précède la quantification. Le filtre anti-repliement
est coché par défaut. Désactivé, l'équation est évaluée directement aux instants
cibles ; pour un WAV, les échantillons sont interpolés sans filtrage préalable.
Activé, le ré-échantillonnage FFT utilise `scipy.signal.resample` et son
hypothèse de prolongement périodique. La durée représentée est N/fe ; le nombre
cible est arrondi à l'entier le plus proche et la fréquence effective affichée
est N_cible/(N/fe). La coupure affichée vaut min(fe_initiale, fe_effective)/2.
La zone Après reste vide si aucun traitement n'est activé.
Les deux menus sont repliés au chargement et après réinitialisation. Lors d'un
ré-échantillonnage, chaque vue fréquentielle conserve sa propre plage de Nyquist,
avec une navigation indépendante. Seules les deux vues temporelles ont une
navigation et un repère de survol synchronisés, sans option à activer. Une réduction colore uniquement
la bande conservée sur la figure Avant ; une augmentation colore uniquement
les bandes ajoutées sur la figure Après.

La quantification reprend le TDM8 : Δ=(xmax−xmin)/(2^B−1), arrondi NumPy puis
saturation des codes dans [0,2^B−1]. Les figures montrent les amplitudes
déquantifiées xmin+code×Δ, et les spectres FFT bilatéraux normalisés par N.
Les champs min/max sont préremplis à partir de S1 avant les traitements,
puis restent modifiables. Une modification de l'équation, de ses paramètres ou du
ré-échantillonnage renouvelle ces valeurs par défaut ; changer le nombre de bits
ou la visualisation conserve les bornes saisies.
Pour un signal constant, la restitution reste constante. Le rapport S/B compare
l'entrée à la sortie ramenée par FFT au nombre initial d'échantillons si nécessaire.
Il est affiché dans l'en-tête Après dès qu'un traitement est actif et suit
10 log10(Σ original² / Σ(original−reconstruit)²), sans recentrage ni normalisation.
Une reconstruction exacte donne +∞ ; deux signaux nuls donnent un rapport
indéfini, et un original nul avec une erreur non nulle donne −∞.

## Convolution et corrélation

Les entrées A et B doivent avoir la même fréquence d'échantillonnage.
Par défaut, les sorties sont des sommes discrètes. La case de normalisation par
le pas temporel multiplie uniquement la sortie par `Δt = 1/fe`.

| Mode | Convolution | Corrélation |
|---|---|---|
| `full` | N + M − 1 échantillons | N + M − 1 échantillons |
| `same` | max(N, M), convention NumPy | N, longueur de A, convention SciPy |
| `valid` | \|N − M\| + 1 échantillons | \|N − M\| + 1 échantillons |

Les modes réduits découpent les valeurs et leur axe ensemble. L'origine de la
convolution complète est `début_A + début_B`.

La corrélation suit `R_AB[k] = somme_j A[j] B[j − k]`. Un retard positif déplace
B vers la droite, sans retournement. L'axe physique des retards inclut
`début_A − début_B`. En convolution, B est retourné avant le glissement.

## ZNCC

À chaque retard, une fenêtre de A de la taille de B est centrée et normalisée
avec le pattern B. Les scores sont bornés à [−1, 1] ; une fenêtre ou un pattern
sans variance donne zéro. La multiplication par Δt est ignorée en ZNCC.

Pour `full` et `same`, les échantillons manquants de A sont remplacés par zéro
et participent au calcul des moyennes et des énergies. La taille de fenêtre reste
constante. Si B est plus long que A, cette convention s'applique aussi à `valid`.
Des scores élevés aux bords sont donc possibles avec un recouvrement partiel.

L'inspection reste celle de la corrélation classique : signaux bruts et aire du
produit brut. Elle illustre le recouvrement, mais son aire ne donne pas directement
le score ZNCC.

## Filtrage idéal

Le filtre est un masque binaire construit sur la grille RFFT du signal. Il multiplie
les coefficients complexes, puis l'IRFFT reconstruit exactement N échantillons,
y compris lorsque N est impair.

- Passe-bas : `f ≤ fc` ; passe-haut : `f ≥ fc`.
- Passe-bande : `f_basse ≤ f ≤ f_haute`.
- Coupe-bande : complément du passe-bande, bornes comprises dans la bande rejetée.

Les coupures sont en Hz, entre 0 et `fe/2`. Les masques passe-bande et coupe-bande
exigent deux coupures strictement ordonnées. H(f) est affiché sur le même axe
d'amplitude que les spectres, avec des valeurs 0 ou 1.

Le filtrage s'applique au bloc complet, périodisé implicitement par la DFT, sans
fenêtrage ni prolongement supplémentaire. Des oscillations aux discontinuités sont
donc possibles.
