export const platforms = [
  ["signaux", "Création de signaux"],
  ["correlation", "Corrélation"],
  ["fourier", "Transformée de Fourier"],
  ["convolution", "Convolution"],
  ["filtrage", "Filtrage idéal"],
  ["numerisation", "Échantillonnage et quantification"],
  ["tfd", "Transformée de Fourier discrète"],
  ["filtrage-reel", "Filtrage réel · RIF / RII"],
];
export const tdsRoot = new URL("../../", import.meta.url);
export const destinations = platforms.map(
  ([folder]) => new URL(folder + "/", tdsRoot).href,
);
