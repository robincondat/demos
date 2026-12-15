export const platforms = [
  ["resolution", "Échantillonnage / quantification"],
  ["histogrammes", "Histogrammes"],
  ["filtrage", "Filtrage"],
  ["contours", "Détection de contours"],
  ["morphologie", "Morphologie mathématique"],
  ["couleurs", "Couleurs"],
  ["coins", "Détection de coins"],
  ["backprojection", "Histogram Backprojection"],
];
export const timRoot = new URL("../../", import.meta.url);
export const destinations = platforms.map(
  ([folder]) => new URL(folder + "/", timRoot).href,
);
