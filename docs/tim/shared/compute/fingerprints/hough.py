"""Présélection des transformations rigides par vote de Hough."""

from itertools import product

import numpy as np


def angular_distance(angles_1, angles_2):
    """
    Calcule la distance angulaire circulaire minimale.

    Arguments:
    - angles_1, angles_2 : angles en radians, sous forme de scalaires ou de tableaux compatibles pour la diffusion NumPy.
    Sortie: Distances angulaires en radians dans [0, π].
    """
    return np.abs((angles_1 - angles_2 + np.pi) % (2*np.pi) - np.pi)


def rotation_matrix(alpha):
    """
    Construit une matrice de rotation dans le repère (ligne, colonne).

    Arguments:
    - alpha : angle de rotation en radians.
    Sortie: Matrice NumPy 2 × 2.
    """
    cos_alpha = np.cos(alpha)
    sin_alpha = np.sin(alpha)

    return np.array([
        [cos_alpha, -sin_alpha],
        [sin_alpha,  cos_alpha]
    ])


def generate_hypotheses(minuties_1, minuties_2):
    """
    Construit les transformations rigides qui superposent les minuties du second ensemble à celles du premier.

    Arguments:
    - minuties_1, minuties_2 : tableaux avec les coordonnées (ligne, colonne) suivies du même nombre d’angles en radians.
    Sortie: Couple formé du tableau des hypothèses (angle, translation de ligne, translation de colonne) et du tableau de leurs poids.
    """

    if len(minuties_1) == 0 or len(minuties_2) == 0:
        return np.empty((0, 3)), np.empty(0)

    nb_orientations = minuties_1.shape[1] - 2

    # Toutes les combinaisons d'orientations
    alpha = (
        minuties_1[:, None, 2:, None]
        - minuties_2[None, :, None, 2:]
    )

    alpha = (alpha + np.pi) % (2*np.pi) - np.pi

    cos_alpha = np.cos(alpha)
    sin_alpha = np.sin(alpha)

    # Coordonnées des minutiae
    lignes_1 = minuties_1[:, None, None, None, 0]
    colonnes_1 = minuties_1[:, None, None, None, 1]

    lignes_2 = minuties_2[None, :, None, None, 0]
    colonnes_2 = minuties_2[None, :, None, None, 1]

    # Translation nécessaire après rotation
    translation_ligne = lignes_1 - (cos_alpha*lignes_2 - sin_alpha*colonnes_2)
    translation_colonne = colonnes_1 - (sin_alpha*lignes_2 + cos_alpha*colonnes_2)

    hypotheses = np.stack([
        alpha.ravel(),
        translation_ligne.ravel(),
        translation_colonne.ravel()
    ], axis=1)

    # Chaque paire de bifurcations génère K² hypothèses.
    # On normalise leur poids pour éviter de favoriser
    # artificiellement les bifurcations.
    poids = np.full(len(hypotheses), 1. / nb_orientations**2)

    return hypotheses, poids


def hough_accumulator(hypotheses, poids, angle_step, trans_step,
                      offset, top_k):
    """
    Regroupe les hypothèses de transformation dans un accumulateur de Hough creux.

    Arguments:
    - hypotheses : tableau N × 3 (angle, translation de ligne, translation de colonne).
    - poids : tableau des N poids de vote.
    - angle_step : pas angulaire demandé, en radians.
    - trans_step : pas de translation, en pixels.
    - offset : trois décalages de la grille, exprimés en fractions de cellule.
    - top_k : nombre maximal de cellules à retenir.
    Sortie: Tableau à quatre colonnes (votes, angle moyen, translation moyenne de ligne, translation moyenne de colonne), trié par votes décroissants.
    """

    # Nombre de cellules angulaires
    n_angle = max(
        1, int(np.ceil(2*np.pi / angle_step))
    )

    angle_step = 2*np.pi / n_angle

    # Quantification des paramètres
    indices_angles = np.floor(
        (hypotheses[:, 0] + np.pi) / angle_step + offset[0]
    ).astype(np.int64) % n_angle

    indices_lignes = np.floor(
        hypotheses[:, 1] / trans_step + offset[1]
    ).astype(np.int64)

    indices_colonnes = np.floor(
        hypotheses[:, 2] / trans_step + offset[2]
    ).astype(np.int64)

    # Encodage des cellules 3D par des indices entiers
    indices_lignes -= indices_lignes.min()
    indices_colonnes -= indices_colonnes.min()

    nb_indices_lignes = int(indices_lignes.max()) + 1
    nb_indices_colonnes = int(indices_colonnes.max()) + 1

    keys = (indices_angles * nb_indices_lignes + indices_lignes) * nb_indices_colonnes + indices_colonnes

    # Accumulateur creux : seules les cellules ayant
    # reçu au moins un vote sont représentées.
    _, inverse = np.unique(
        keys, return_inverse=True
    )

    votes = np.bincount(inverse, weights=poids)

    # Moyenne circulaire pondérée des rotations
    sum_cos = np.bincount(
        inverse, weights=poids * np.cos(hypotheses[:, 0])
    )

    sum_sin = np.bincount(
        inverse, weights=poids * np.sin(hypotheses[:, 0])
    )

    mean_alpha = np.arctan2(sum_sin, sum_cos)

    # Moyennes pondérées des translations
    mean_tr = np.bincount(
        inverse, weights=poids * hypotheses[:, 1]
    ) / votes

    mean_tc = np.bincount(
        inverse, weights=poids * hypotheses[:, 2]
    ) / votes

    # Extraction des meilleures cellules
    nb_cellules_retenues = min(top_k, len(votes))

    indices = np.argpartition(
        votes, -nb_cellules_retenues
    )[-nb_cellules_retenues:]

    indices = indices[
        np.argsort(votes[indices])[::-1]
    ]

    return np.column_stack([
        votes[indices],
        mean_alpha[indices],
        mean_tr[indices],
        mean_tc[indices]
    ])


def select_hypotheses(terminaisons_1, bifurcations_1, terminaisons_2, bifurcations_2,
                      top_k=30,
                      fast_dist=20.,
                      angle_step=np.deg2rad(5),
                      trans_step=5.,
                      shifted_grids=True):
    """
    Présélectionne les transformations de l’empreinte 2 vers l’empreinte 1 par vote de Hough.

    Arguments:
    - terminaisons_1, terminaisons_2 : tableaux N × 3 des terminaisons orientées.
    - bifurcations_1, bifurcations_2 : tableaux M × 5 des bifurcations orientées.
    - top_k : nombre maximal de transformations retenues avant l’ajout de l’identité.
    - fast_dist : paramètre de compatibilité inutilisé.
    - angle_step : pas de rotation demandé, en radians.
    - trans_step : pas de translation, en pixels.
    - shifted_grids : indique si plusieurs grilles décalées sont utilisées.
    Sortie: Liste de triplets (opposé du nombre de votes, angle en radians, vecteur de translation), identité comprise.
    """

    if top_k < 1 or angle_step <= 0 or trans_step <= 0:
        raise ValueError("Paramètres de Hough invalides")

    # Génération vectorisée des hypothèses
    hypotheses_terminaisons, poids_terminaisons = generate_hypotheses(terminaisons_1, terminaisons_2)
    hypotheses_bifurcations, poids_bifurcations = generate_hypotheses(bifurcations_1, bifurcations_2)

    hypotheses_combinees = np.concatenate([hypotheses_terminaisons, hypotheses_bifurcations], axis=0)
    poids_combines = np.concatenate([poids_terminaisons, poids_bifurcations])

    if len(hypotheses_combinees) == 0:
        return [(0., 0., np.zeros(2))]

    # Centrage de l'espace des transformations sur
    # le barycentre de l'empreinte 2.
    #
    # Cela réduit le couplage entre les erreurs
    # de rotation et de translation.

    center = np.concatenate([
        terminaisons_2[:, :2],
        bifurcations_2[:, :2]
    ], axis=0).mean(axis=0)

    cos_alpha = np.cos(hypotheses_combinees[:, 0])
    sin_alpha = np.sin(hypotheses_combinees[:, 0])

    hypotheses_combinees[:, 1] += cos_alpha*center[0] - sin_alpha*center[1]
    hypotheses_combinees[:, 2] += sin_alpha*center[0] + cos_alpha*center[1]

    # Plusieurs grilles décalées pour réduire
    # les effets de quantification
    if shifted_grids:
        offsets = list(product([0., 0.5], repeat=3))
    else:
        offsets = [(0., 0., 0.)]

    candidates = []

    for offset in offsets:

        cellules_candidates = hough_accumulator(
            hypotheses_combinees, poids_combines,
            angle_step,
            trans_step,
            offset,
            top_k
        )

        candidates.append(cellules_candidates)

    candidates = np.concatenate(candidates, axis=0)

    # Tri décroissant selon le nombre de votes
    candidates = candidates[
        np.argsort(candidates[:, 0])[::-1]
    ]

    # Suppression des transformations redondantes
    selected = []

    for votes, alpha, translation_ligne, translation_colonne in candidates:

        position = np.array([translation_ligne, translation_colonne])

        redundant = False

        for _, a, p in selected:

            da = angular_distance(alpha, a)
            dt = np.linalg.norm(position - p)

            if (da < angle_step / 2
                    and dt < trans_step / 2):

                redundant = True
                break

        if redundant:
            continue

        selected.append((votes, alpha, position))

        if len(selected) >= top_k:
            break

    # Retour dans le repère original
    hypotheses = []

    for votes, alpha, position in selected:

        matrice_rotation = rotation_matrix(alpha)

        translation = position - matrice_rotation @ center

        # Score négatif car davantage de votes
        # correspond à une meilleure hypothèse.
        hypotheses.append((
            -votes,
            alpha,
            translation
        ))

    # Conservation de l'identité comme hypothèse
    hypotheses.append((0., 0., np.zeros(2)))

    return hypotheses
