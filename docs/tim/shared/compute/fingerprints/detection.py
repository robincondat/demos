"""Detection reprise de la correction TDM9 (parametres fixes)."""
import numpy as np
import cv2
import skimage.morphology

def preprocessing(image_binarisee):
    """
    Amincit les crêtes de l’empreinte et élimine les composantes de moins de 10 pixels.

    Arguments:
    - image_binarisee : tableau NumPy 2D uint8, avec les crêtes à 0 et le fond à 255.
    Sortie: image_amincie : tableau NumPy 2D booléen, avec les crêtes à True.
    """
    image_amincie = skimage.morphology.thin(~image_binarisee)
    
    image_amincie = skimage.morphology.remove_small_objects(
        image_amincie,
        min_size=10,
        connectivity=2
    )
    
    return image_amincie

def apply_kernel(image_amincie, kernel):
    """
    Applique un motif Hit or Miss avec une bordure constante à zéro.

    Arguments:
    - image_amincie : tableau NumPy 2D binaire, converti en uint8 pour OpenCV.
    - kernel : tableau NumPy 2D contenant les valeurs 1, -1 ou 0.
    Sortie: Tableau NumPy N × 2 des coordonnées (ligne, colonne) détectées, ou None si le motif est absent.
    """
    # Application de Hit or Miss
    # borderType et borderValue sont définis pour avoir un padding constant à 0
    mask_hit_or_miss = cv2.morphologyEx(image_amincie.astype(np.uint8),
                                        cv2.MORPH_HITMISS,
                                        kernel,
                                        borderType=cv2.BORDER_CONSTANT,
                                        borderValue=0)
    
    # On vérifie si on a au moins un pixel blanc en sortie
    if mask_hit_or_miss.sum()>0:
        # Récupération des coordonnées des pixels blancs
        return np.argwhere(mask_hit_or_miss>0)
    else:
        return None

def create_kernels_terminaisons():

    """
    Construit les huit motifs correspondant aux terminaisons.

    Arguments:
    - Aucun.
    Sortie: Liste de huit tableaux NumPy 3 × 3 utilisables avec Hit or Miss.
    """
    kernel_1 = np.array([[-1,-1,-1],
                        [-1, 1, 1],
                        [-1,-1,-1]])

    kernel_2 = np.array([[-1,-1,-1],
                        [-1, 1,-1],
                        [-1,-1, 1]])
    kernels = []

    kernels.append(kernel_1)
    kernels.append(kernel_2)
    
    for code_rotation in [0,1,2]:
        kernels.append(cv2.rotate(kernel_1,code_rotation))
        kernels.append(cv2.rotate(kernel_2,code_rotation))
    
    return kernels

def detect_terminaisons(image_amincie):
    """
    Regroupe les terminaisons détectées par les huit motifs Hit or Miss.

    Arguments:
    - image_amincie : tableau NumPy 2D binaire représentant le squelette.
    Sortie: Tableau NumPy N × 2 des coordonnées (ligne, colonne), ou None si aucune terminaison n’est détectée.
    """
    kernels_terminaisons = create_kernels_terminaisons()
    groupes_terminaisons = []
    for kernel in kernels_terminaisons:
        coords_terminaisons_motif = apply_kernel(image_amincie, kernel)
        if coords_terminaisons_motif is not None:
            groupes_terminaisons.append(coords_terminaisons_motif)

    if len(groupes_terminaisons)>0:
        return np.concat(groupes_terminaisons, axis=0)
    else:
        return None

def create_kernels_bifurcations():

    """
    Construit les seize motifs correspondant aux bifurcations.

    Arguments:
    - Aucun.
    Sortie: Liste de seize tableaux NumPy 3 × 3 utilisables avec Hit or Miss.
    """
    kernel_1 = np.array([[ 1,-1,-1],
                        [-1, 1, 1],
                        [-1, 1,-1]])

    kernel_2 = np.array([[-1,-1, 1],
                        [ 1, 1,-1],
                        [-1,-1, 1]])

    kernel_3 = np.array([[ 1,-1, 1],
                        [-1, 1,-1],
                        [-1,-1, 1]])

    kernel_4 = np.array([[-1, 1,-1],
                        [ 1, 1, 1],
                        [-1,-1,-1]])
    kernels = []

    kernels.append(kernel_1)
    kernels.append(kernel_2)
    kernels.append(kernel_3)
    kernels.append(kernel_4)
    
    for code_rotation in [0,1,2]:
        kernels.append(cv2.rotate(kernel_1,code_rotation))
        kernels.append(cv2.rotate(kernel_2,code_rotation))
        kernels.append(cv2.rotate(kernel_3,code_rotation))
        kernels.append(cv2.rotate(kernel_4,code_rotation))
    
    return kernels

def detect_bifurcations(image_amincie):
    """
    Regroupe les bifurcations détectées par les motifs Hit or Miss.

    Arguments:
    - image_amincie : tableau NumPy 2D binaire représentant le squelette.
    Sortie: Tableau NumPy M × 2 des coordonnées (ligne, colonne), ou None si aucune bifurcation n’est détectée.
    """
    kernels_bifurcations = create_kernels_bifurcations()
    groupes_bifurcations = []
    for kernel in kernels_bifurcations:
        coords_bifurcations_motif = apply_kernel(image_amincie, kernel)
        if coords_bifurcations_motif is not None:
            groupes_bifurcations.append(coords_bifurcations_motif)

    if len(groupes_bifurcations)>0:
        return np.concat(groupes_bifurcations, axis=0)
    else:
        return None

def filter_minutiaes(image_amincie, terminaisons, bifurcations):
    """
    Conserve les minuties situées dans le masque convexe érodé. Le masque a les dimensions du squelette.

    Arguments:
    - image_amincie : tableau NumPy 2D binaire représentant le squelette.
    - terminaisons : tableau N × 2 des coordonnées (ligne, colonne), ou None.
    - bifurcations : tableau M × 2 des coordonnées (ligne, colonne), ou None.
    Sortie: Couple des tableaux des terminaisons et des bifurcations filtrées. Chaque tableau peut être vide.
    """
    # Récupération des coordonnées des pixels actifs de l'image amincie
    coords_pixels_actifs = cv2.findNonZero(image_amincie.astype(np.uint8))
    
    if coords_pixels_actifs is None:
        return np.empty((0, 2), dtype=int), np.empty((0, 2), dtype=int)

    # Calcul du contour convexe à partir des différents contours détectés
    enveloppe_convexe = cv2.convexHull(coords_pixels_actifs)
    
    # Création du masque convexe
    masque_convexe = np.zeros_like(image_amincie, dtype=np.uint8)
    cv2.drawContours(masque_convexe,[enveloppe_convexe],-1,255,-1)
    
    # Erosion du masque convexe
    masque_convexe_erode = cv2.erode(masque_convexe,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(25,25)))
    
    # Filtrage des terminaisons et bifurcations inclus dans le masque convexe érodé
    terminaisons_filtrees = np.array([
        point for point in ([] if terminaisons is None else terminaisons)
        if masque_convexe_erode[int(point[0]), int(point[1])]
    ], dtype=int).reshape(-1, 2)
    bifurcations_filtrees = np.array([
        point for point in ([] if bifurcations is None else bifurcations)
        if masque_convexe_erode[int(point[0]), int(point[1])]
    ], dtype=int).reshape(-1, 2)
    
    return terminaisons_filtrees, bifurcations_filtrees
