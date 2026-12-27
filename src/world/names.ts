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

/** Etichette di OpenStreetMap che contengono marchi veri. */
export const mapLabel = (n: string) => (n === 'Locarno FART' ? `Locarno ${NAMES.valley}` : n);
