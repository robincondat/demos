"""Estimation des orientations des minuties à partir du squelette."""

import numpy as np


def orientation_minutiae(image_amincie, terminaisons, bifurcations,
                         max_dist=15, sigma=5):
    """
    Estime les orientations par suivi du squelette et analyse en composantes principales (ACP) pondérée.

    Arguments:
    - image_amincie : tableau NumPy 2D, avec les crêtes non nulles.
    - terminaisons : tableau N × 2 des coordonnées (ligne, colonne).
    - bifurcations : tableau M × 2 des coordonnées (ligne, colonne).
    - max_dist : distance maximale de parcours d’une branche, en pixels.
    - sigma : écart-type de la pondération gaussienne, en pixels.
    Sortie: Couple de tableaux N × 3 et M × 5 avec les coordonnées suivies des angles, en radians dans [0, 2π[, dans le sens trigonométrique vers l’intérieur des branches. Les angles indéterminés valent NaN.
    """

    if max_dist < np.sqrt(2) or sigma <= 0:
        raise ValueError("Paramètres de distance invalides")

    squelette_borde = np.pad(np.asarray(image_amincie) != 0, 1)
    terminaisons = np.asarray(terminaisons).reshape(-1, 2)
    bifurcations = np.asarray(bifurcations).reshape(-1, 2)

    hauteur, largeur = squelette_borde.shape

    offsets = [
        (-1, -1), (-1, 0), (-1, 1),
        (0, -1),           (0, 1),
        (1, -1),  (1, 0),  (1, 1)
    ]

    # --------------------------------------------------------
    # Récupération des voisins d'un pixel du squelette
    # --------------------------------------------------------
    def get_neighbors(point, remove_shortcuts=True):

        """
        Liste les voisins actifs d’un pixel en connexité 8.

        Arguments:
        - point : couple (ligne, colonne) dans le squelette entouré d’une bordure.
        - remove_shortcuts : indique si les connexions diagonales redondantes sont écartées.
        Sortie: Liste des coordonnées (ligne, colonne) des voisins retenus.
        """
        ligne, colonne = point
        neighbors = []

        for delta_ligne, delta_colonne in offsets:

            ligne_voisine, colonne_voisine = ligne + delta_ligne, colonne + delta_colonne

            if not (0 <= ligne_voisine < hauteur and 0 <= colonne_voisine < largeur):
                continue

            if not squelette_borde[ligne_voisine, colonne_voisine]:
                continue

            # Suppression des connexions diagonales redondantes
            if remove_shortcuts and delta_ligne != 0 and delta_colonne != 0:
                if squelette_borde[ligne + delta_ligne, colonne] or squelette_borde[ligne, colonne + delta_colonne]:
                    continue

            neighbors.append((ligne_voisine, colonne_voisine))

        return neighbors

    # --------------------------------------------------------
    # Suivi d'une branche et calcul des distances géodésiques
    # --------------------------------------------------------
    def follow_branch(start, first):

        """
        Suit une branche du squelette jusqu’à une jonction, une extrémité, une boucle ou la limite de distance.

        Arguments:
        - start : coordonnées de la minutie dans le squelette entouré d’une bordure.
        - first : coordonnées du premier voisin de la branche.
        Sortie: Couple de tableaux contenant les points parcourus et leurs distances géodésiques en pixels depuis le départ.
        """
        points = [start, first]

        distances = [
            0.,
            np.hypot(first[0] - start[0],
                     first[1] - start[1])
        ]

        visited = {start, first}

        previous = start
        current = first

        while distances[-1] < max_dist:

            neighbors = get_neighbors(current)

            candidates = [
                point for point in neighbors if point != previous
            ]

            # Arrêt sur une terminaison ou une bifurcation
            if len(candidates) != 1:
                break

            next_point = candidates[0]

            # Protection contre les boucles
            if next_point in visited:
                break

            step = np.hypot(
                next_point[0] - current[0],
                next_point[1] - current[1]
            )

            new_dist = distances[-1] + step

            if new_dist > max_dist:
                break

            points.append(next_point)
            distances.append(new_dist)
            visited.add(next_point)

            previous = current
            current = next_point

        return (
            np.asarray(points, dtype=float),
            np.asarray(distances, dtype=float)
        )

    # --------------------------------------------------------
    # Estimation de l'orientation par ACP pondérée
    # --------------------------------------------------------
    def compute_angle(points, distances):

        """
        Estime l’orientation d’une branche par ACP pondérée.

        Arguments:
        - points : tableau N × 2 des coordonnées (ligne, colonne) le long de la branche.
        - distances : tableau des N distances géodésiques depuis la minutie.
        Sortie: Angle en radians dans [0, 2π[, ou NaN si la direction est indéterminée.
        """
        if len(points) < 2:
            return np.nan

        # Pondération gaussienne selon la distance géodésique
        weights = np.exp(-0.5 * (distances / sigma)**2)
        weights /= weights.sum()

        # Barycentre pondéré
        center = np.sum(
            points * weights[:, None], axis=0
        )

        centered = points - center

        # Matrice de covariance pondérée
        covariance = (centered * weights[:, None]).T @ centered

        # Décomposition en valeurs et vecteurs propres
        eigenvalues, eigenvectors = np.linalg.eigh(covariance)

        if eigenvalues[-1] <= 1e-12:
            return np.nan

        direction = eigenvectors[:, -1]

        # Direction moyenne vers l'intérieur de la branche
        reference = np.sum(
            (points - points[0]) * weights[:, None],
            axis=0
        )

        # Si la direction dominante est mal définie,
        # utilisation de la direction moyenne de la branche
        anisotropy = (
            (eigenvalues[-1] - eigenvalues[0])
            / eigenvalues[-1]
        )

        if anisotropy < 0.2:
            direction = reference

        if np.linalg.norm(direction) < 1e-12:
            direction = points[1] - points[0]

        # Levée de l'ambiguïté de 180 degrés
        if np.dot(direction, reference) < 0:
            direction = -direction

        # Coordonnées matricielles -> cartésiennes
        theta = np.arctan2(-direction[0], direction[1])

        return theta % (2 * np.pi)

    # --------------------------------------------------------
    # Traitement générique des minutiae
    # --------------------------------------------------------
    def process_minutiae(coords, n_branches):

        """
        Calcule et trie les orientations des branches de chaque minutie.

        Arguments:
        - coords : tableau N × 2 des coordonnées (ligne, colonne) dans l’image amincie.
        - n_branches : nombre de branches attendu par minutie.
        Sortie: Tableau de N lignes avec les coordonnées suivies de n_branches angles, initialisés à NaN.
        """
        result = np.full(
            (len(coords), 2 + n_branches), np.nan
        )

        result[:, :2] = coords

        for i, (ligne, colonne) in enumerate(coords):

            start = (int(ligne) + 1, int(colonne) + 1)

            # Vérification de la position de la minutie
            if not (1 <= start[0] < hauteur - 1
                    and 1 <= start[1] < largeur - 1):
                continue

            if not squelette_borde[start]:
                continue

            neighbors = get_neighbors(start)

            # Retour au voisinage 8-connexe classique si
            # la suppression des diagonales change le nombre
            # de branches attendu par le Hit-or-Miss
            if len(neighbors) != n_branches:
                neighbors = get_neighbors(
                    start, remove_shortcuts=False
                )

            if len(neighbors) != n_branches:
                continue

            angles = []

            for neighbor in neighbors:

                points, distances = follow_branch(
                    start, neighbor
                )

                theta = compute_angle(points, distances)
                angles.append(theta)

            result[i, 2:] = np.sort(angles)

        return result

    # --------------------------------------------------------
    # Calcul des orientations
    # --------------------------------------------------------
    terminaisons = process_minutiae(terminaisons, 1)
    bifurcations = process_minutiae(bifurcations, 3)

    return terminaisons, bifurcations
