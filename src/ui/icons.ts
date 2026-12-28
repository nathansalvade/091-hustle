/** Icone di tasti, mouse e gamepad disegnate a linee: nessun carattere o immagine esterna. */
const svg = (w: number, body: string) => `<svg class="ico" viewBox="0 0 ${w} 24" style="width:${w / 24 * 1.6}em" aria-hidden="true">${body}</svg>`;
const ARROW = { su: 0, destra: 90, giu: 180, sinistra: 270 };
export const arrow = (d: keyof typeof ARROW) => `<kbd aria-label="Freccia ${d === 'giu' ? 'giù' : d}">${`<svg viewBox="0 0 24 24" class="freccia" style="rotate:${ARROW[d]}deg" aria-hidden="true"><path d="M12 19V6M6.5 11 12 5.5 17.5 11"/></svg>`}</kbd>`;
export const key = (t: string) => `<kbd>${t}</kbd>`;
export const face = (t: string) => `<i class="tondo">${t}</i>`;
export const shoulder = (t: string) => `<i class="dorso">${t}</i>`;
export const mouse = svg(24, '<rect x="6" y="2.5" width="12" height="19" rx="6"/><path d="M12 6v4"/>');
export const stick = (side: string, press = false) => svg(24, `<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6.2"${press ? ' class="pieno"' : ''}/><text x="12" y="15" ${press ? 'class="scuro"' : ''}>${side}</text>`);
export const dpadUp = svg(24, '<path d="M9 2.5h6V9h6.5v6H15v6.500H9V15H2.500V9H9z"/><path class="pieno" d="M9.700 3.200h4.600V9H9.700z"/>');
