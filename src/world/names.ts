/**
 * Nomi di fantasia per marchi e aziende: stessa forma di quelli veri (tre sigle da tre lettere, quattro lettere...),
 * ma inventati. I nomi di luoghi e vie restano reali.
 */
export const NAMES = {
  /** ferrovia nazionale, in tre lingue */
  rail: 'TBB CLT FLT',
  /** treni regionali */
  regional: 'VELA',
  /** ferrovia e autobus delle valli */
  valley: 'FALV',
  valleyGate: 'FERROVIA LOCARNO-VALLI',
  shop: 'vado',
  kiosk: 'edicola',
  cafe: 'Caffè Verbano',
} as const;

/** Insegne dei negozi: tutte inventate. L'ordine e' quello di SIGNS in tools/pipeline/buildings.py; dalla 24 in poi sono generiche. */
export const SHOPS: readonly (readonly [name: string, bg: string, fg: string])[] = [
  ['Moda Lucilla', '#1d1f22', '#f1ece2'], ['Parrucchiere Nadir', '#f3f1ec', '#22282c'], ['Orafo Belmonte', '#1f2b26', '#d9bd7a'], ['Edicola Sole', '#c9a01c', '#1a1a1a'], ['Bottega del Borgo', '#2f6b3f', '#f7f4ea'], ['Sport Alpe', '#17467e', '#ffffff'],
  ['Casa Arredi', '#ece7dc', '#5a3a26'], ['Calzature Rivetta', '#5b2430', '#f4e9dc'], ['Libreria La Vela', '#274a5c', '#f2efe6'], ['Punto Telefono', '#e8ecee', '#2160a8'], ['Cicli Verzella', '#d2461f', '#ffffff'], ['Galleria Ombra', '#f4f3ef', '#1b1c1e'],
  ['Ottica Chiara', '#e9f0f2', '#0f5a73'], ['Panetteria Fornasa', '#8a5a2b', '#fbf3e2'], ['Profumeria Iris', '#3a2a45', '#ecdff0'], ['Viaggi Bussola', '#12637a', '#ffffff'], ['Fiori Magnolia', '#e8efe2', '#3c6b36'], ['Ristorante Al Pozzo', '#6b1f1c', '#f3e3c4'],
  ['Caffè Portico', '#3b2a20', '#f0dfc0'], ['Bar Lanterna', '#20352c', '#e9d9a6'], ['Banca del Lago', '#0f2c4c', '#e6edf2'], ['Farmacia Camelia', '#1f7a45', '#ffffff'], ['Pizza e Via', '#b5291f', '#fff4dc'], ['Gelateria Neve', '#f6e9ea', '#b23a56'],
  ['Cartoleria Penna', '#f0ead8', '#27466b'], ['Tessuti Ornella', '#5d6b52', '#f3efe2'], ['Studio Ponente', '#e4e2dc', '#2b2e31'], ['Ferramenta Incudine', '#23364a', '#f2c230'], ['Lavanderia Brezza', '#dfeaf0', '#1d6f98'], ['Immobiliare Colle', '#2c3136', '#dfe3e6'], ['Enoteca Grappolo', '#4a1a2c', '#ecd9b8'], ['Giochi Trottola', '#f2c12e', '#8a1f3c'],
];

/** Etichette di OpenStreetMap che contengono marchi veri. */
export const mapLabel = (n: string) => (n === 'Locarno FART' ? `Locarno ${NAMES.valley}` : n);
