"""Recalage et appariement des minuties orientées."""

from itertools import permutations

import numpy as np
from scipy.optimize import linear_sum_assignment
from scipy.spatial.distance import cdist

from .hough import angular_distance, rotation_matrix, select_hypotheses


def angular_distance_matrix(angles_1, angles_2):
    """
    Calcule les distances angulaires entre toutes les paires de minuties, en essayant les permutations d’orientations.

    Arguments:
    - angles_1, angles_2 : tableaux N × K et M × K contenant uniquement les angles en radians.
    Sortie: Tableau N × M des distances angulaires moyennes minimales, en radians.
    """
    nb_orientations = angles_1.shape[1]

    distances_angulaires = np.full((len(angles_1), len(angles_2)), np.inf)

    for perm in permutations(range(nb_orientations)):
        diff = angular_distance(
            angles_1[:, None, :],
            angles_2[None, :, perm]
        )

        distances_angulaires = np.minimum(distances_angulaires, diff.mean(axis=2))

    return distances_angulaires


def transform_minutiae(minuties, alpha, translation):
    """
    Applique une transformation rigide aux coordonnées et aux orientations des minuties.

    Arguments:
    - minuties : tableau des coordonnées (ligne, colonne) suivies des angles.
    - alpha : angle de rotation en radians.
    - translation : vecteur de translation (ligne, colonne) en pixels.
    Sortie: Copie du tableau avec coordonnées transformées et angles ramenés dans [0, 2π[.
    """

    matrice_rotation = rotation_matrix(alpha)

    minuties_transformees = minuties.copy()
    minuties_transformees[:, :2] = minuties[:, :2] @ matrice_rotation.T + translation
    minuties_transformees[:, 2:] = (minuties[:, 2:] + alpha) % (2*np.pi)

    return minuties_transformees


def optimal_assignment(minuties_1, minuties_2,
                       sigma_d=5.,
                       sigma_theta=np.deg2rad(20),
                       max_dist=15.,
                       max_angle=np.deg2rad(60),
                       penalty=3.):
    """
    Apparie deux ensembles de minuties déjà recalés en minimisant le coût total.

    Arguments:
    - minuties_1, minuties_2 : tableaux du même type de minuties orientées.
    - sigma_d : échelle de normalisation de la distance spatiale, en pixels.
    - sigma_theta : échelle de normalisation de la distance angulaire, en radians.
    - max_dist : distance spatiale maximale, en pixels.
    - max_angle : distance angulaire maximale, en radians.
    - penalty : coût d’une minutie sans correspondance.
    Sortie: Coût total et deux tableaux d’indices des minuties appariées, un par ensemble.
    """

    nb_minuties_1, nb_minuties_2 = len(minuties_1), len(minuties_2)

    empty = np.empty(0, dtype=int)

    if nb_minuties_1 == 0 or nb_minuties_2 == 0:
        return penalty * (nb_minuties_1 + nb_minuties_2), empty, empty

    # Distances spatiales et angulaires
    distances_spatiales = cdist(minuties_1[:, :2], minuties_2[:, :2])

    distances_angulaires = angular_distance_matrix(
        minuties_1[:, 2:], minuties_2[:, 2:]
    )

    # Coût normalisé
    couts = distances_spatiales / sigma_d + distances_angulaires / sigma_theta

    # Rejet des correspondances incompatibles
    valid = (distances_spatiales <= max_dist) & (distances_angulaires <= max_angle)

    couts[~valid] = np.inf

    # Formulation symétrique des non-correspondances
    #
    # Coût total :
    # somme des coûts des matchs
    # + penalty * nombre de minutiae non appariées
    #
    # Une correspondance économise deux pénalités.

    couts = couts - 2 * penalty

    # Colonnes fictives : possibilité de ne pas apparier
    # chacune des N minutiae de M1
    couts_etendus = np.concatenate([
        couts,
        np.zeros((nb_minuties_1, nb_minuties_1))
    ], axis=1)

    rows, cols = linear_sum_assignment(couts_etendus)

    # Conservation des correspondances réelles
    keep = cols < nb_minuties_2

    rows = rows[keep]
    cols = cols[keep]

    # Coût symétrique total
    total_cost = (
        penalty * (nb_minuties_1 + nb_minuties_2)
        + couts[rows, cols].sum()
    )

    return total_cost, rows, cols


def estimate_rigid_transform(points_cibles, points_source):
    """
    Estime par décomposition en valeurs singulières la transformation rigide des points source vers les points cibles.

    Arguments:
    - points_cibles, points_source : tableaux N × 2 des points correspondants (ligne, colonne).
    Sortie: Couple formé de l’angle de rotation en radians et du vecteur de translation en pixels.
    """

    centre_cible = points_cibles.mean(axis=0)
    centre_source = points_source.mean(axis=0)

    cibles_centrees = points_cibles - centre_cible
    source_centree = points_source - centre_source

    covariance = source_centree.T @ cibles_centrees

    U, S, Vt = np.linalg.svd(covariance)

    matrice_rotation = Vt.T @ U.T

    # Interdiction des transformations par symétrie
    if np.linalg.det(matrice_rotation) < 0:
        Vt[-1, :] *= -1
        matrice_rotation = Vt.T @ U.T

    alpha = np.arctan2(matrice_rotation[1, 0], matrice_rotation[0, 0])

    translation = centre_cible - matrice_rotation @ centre_source

    return alpha, translation


def _raffiner_recalage_icp(minuties_cibles, minuties_source, evaluer,
                           best_result, best_transform, max_dist, icp_iterations):
    """Affine le recalage à partir des minuties déjà appariées."""
    terminaisons_1, bifurcations_1 = minuties_cibles
    terminaisons_2, bifurcations_2 = minuties_source
    best_cost = best_result[0]

    for _ in range(icp_iterations):

        _, indices_terminaisons_1, indices_terminaisons_2, indices_bifurcations_1, indices_bifurcations_2 = best_result

        points_cibles = np.concatenate([
            terminaisons_1[indices_terminaisons_1, :2],
            bifurcations_1[indices_bifurcations_1, :2]
        ], axis=0)

        points_source = np.concatenate([
            terminaisons_2[indices_terminaisons_2, :2],
            bifurcations_2[indices_bifurcations_2, :2]
        ], axis=0)

        if len(points_cibles) < 3:
            break

        # Rejet des correspondances spatialement aberrantes
        alpha, translation = best_transform

        matrice_rotation = rotation_matrix(alpha)

        residuals = np.linalg.norm(
            points_cibles - (points_source @ matrice_rotation.T + translation),
            axis=1
        )

        median = np.median(residuals)

        mad = np.median(
            np.abs(residuals - median)
        )

        threshold = min(
            max_dist,
            median + 3 * max(1., 1.4826 * mad)
        )

        valid = residuals <= threshold

        if valid.sum() < 3:
            break

        # Nouvelle transformation estimée à partir
        # de toutes les bonnes correspondances
        alpha, translation = estimate_rigid_transform(
            points_cibles[valid], points_source[valid]
        )

        result = evaluer(alpha, translation)

        # Conservation du recalage uniquement
        # s'il améliore effectivement le score
        if result[0] >= best_cost - 1e-8:
            break

        best_cost = result[0]
        best_result = result
        best_transform = (alpha, translation)

    return best_cost, best_result


def _masque_minuties_valides(minuties):
    return np.isfinite(minuties).all(axis=1)


def match(terminaisons_1, bifurcations_1, terminaisons_2, bifurcations_2,
          sigma_d=5.,
          sigma_theta=np.deg2rad(20),
          max_dist=15.,
          max_angle=np.deg2rad(60),
          penalty=3.,
          top_k=30,
          fast_dist=20.,
          icp_iterations=5):
    """
    Recale deux empreintes et apparie leurs terminaisons et leurs bifurcations.

    Arguments:
    - terminaisons_1, terminaisons_2 : tableaux N × 3 de coordonnées et d’angles.
    - bifurcations_1, bifurcations_2 : tableaux M × 5 de coordonnées et d’angles.
    - sigma_d, sigma_theta : échelles de normalisation des distances spatiales (pixels) et angulaires (radians).
    - max_dist, max_angle : distances maximales d’appariement, en pixels et en radians.
    - penalty : coût d’une minutie sans correspondance.
    - top_k : nombre maximal d’hypothèses de Hough retenues avant l’ajout de l’identité.
    - fast_dist : paramètre de compatibilité transmis à la présélection.
    - icp_iterations : nombre maximal d’itérations de raffinement du recalage.
    Sortie: Score de similarité de 0 à 100 (plus élevé pour des empreintes proches), puis tableaux 2 × N et 2 × M d’indices d’origine des terminaisons et des bifurcations appariées. Si toutes les minuties sont absentes ou invalides, la fonction renvoie 100 et des correspondances vides.
    """

    # Conversion et filtrage des minutiae invalides,
    # en conservant leurs indices d'origine
    def prepare(minuties, n_colonnes):

        """
        Écarte les minuties comportant des valeurs non finies.

        Arguments:
        - minuties : données des minuties à convertir en tableau numérique.
        - n_colonnes : nombre de colonnes par minutie.
        Sortie: Tableau filtré et indices des lignes conservées dans le tableau d’origine.
        """
        minuties = np.asarray(minuties, dtype=float).reshape(-1, n_colonnes)

        indices = np.flatnonzero(
            _masque_minuties_valides(minuties)
        )

        return minuties[indices], indices

    terminaisons_1, indices_origine_terminaisons_1 = prepare(terminaisons_1, 3)
    terminaisons_2, indices_origine_terminaisons_2 = prepare(terminaisons_2, 3)

    bifurcations_1, indices_origine_bifurcations_1 = prepare(bifurcations_1, 5)
    bifurcations_2, indices_origine_bifurcations_2 = prepare(bifurcations_2, 5)

    nb_minuties_total = (
        len(terminaisons_1) + len(terminaisons_2)
        + len(bifurcations_1) + len(bifurcations_2)
    )

    empty = np.empty((2, 0), dtype=int)

    if nb_minuties_total == 0:
        return 100., empty, empty

    # --------------------------------------------------------
    # Evaluation précise d'une transformation
    # --------------------------------------------------------

    def evaluate(alpha, translation):

        """
        Évalue une transformation de l’empreinte 2 vers l’empreinte 1.

        Arguments:
        - alpha : angle de rotation en radians.
        - translation : vecteur de translation en pixels.
        Sortie: Coût cumulé et quatre tableaux d’indices, dans l’ordre référence puis empreinte recalée, pour les terminaisons puis les bifurcations.
        """
        terminaisons_2_recalees = transform_minutiae(
            terminaisons_2, alpha, translation
        )

        bifurcations_2_recalees = transform_minutiae(
            bifurcations_2, alpha, translation
        )

        cout_terminaisons, indices_terminaisons_1, indices_terminaisons_2 = optimal_assignment(
            terminaisons_1, terminaisons_2_recalees,
            sigma_d, sigma_theta,
            max_dist, max_angle, penalty
        )

        cout_bifurcations, indices_bifurcations_1, indices_bifurcations_2 = optimal_assignment(
            bifurcations_1, bifurcations_2_recalees,
            sigma_d, sigma_theta,
            max_dist, max_angle, penalty
        )

        return cout_terminaisons + cout_bifurcations, indices_terminaisons_1, indices_terminaisons_2, indices_bifurcations_1, indices_bifurcations_2

    # --------------------------------------------------------
    # Présélection des meilleures transformations
    # --------------------------------------------------------

    hypotheses = select_hypotheses(
        terminaisons_1, bifurcations_1, terminaisons_2, bifurcations_2,
        top_k=top_k,
        fast_dist=fast_dist
    )

    best_cost = np.inf
    best_result = None
    best_transform = None

    for _, alpha, translation in hypotheses:

        result = evaluate(alpha, translation)

        if result[0] < best_cost:

            best_cost = result[0]
            best_result = result
            best_transform = (alpha, translation)

    # --------------------------------------------------------
    # Raffinement du meilleur recalage par ICP
    # --------------------------------------------------------

    best_cost, best_result = _raffiner_recalage_icp(
        (terminaisons_1, bifurcations_1), (terminaisons_2, bifurcations_2),
        evaluate, best_result, best_transform, max_dist, icp_iterations
    )

    # --------------------------------------------------------
    # Résultats finaux
    # --------------------------------------------------------

    _, indices_terminaisons_1, indices_terminaisons_2, indices_bifurcations_1, indices_bifurcations_2 = best_result

    # Récupération des indices des tableaux d'origine
    correspondances_terminaisons = np.stack([
        indices_origine_terminaisons_1[indices_terminaisons_1], indices_origine_terminaisons_2[indices_terminaisons_2]
    ])

    correspondances_bifurcations = np.stack([
        indices_origine_bifurcations_1[indices_bifurcations_1], indices_origine_bifurcations_2[indices_bifurcations_2]
    ])

    similarity = 100 * (1 - best_cost / (penalty * nb_minuties_total))
    similarity = np.clip(similarity, 0., 100.)

    return similarity, correspondances_terminaisons, correspondances_bifurcations
