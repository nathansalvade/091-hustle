import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const text = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

it('la versione ha note complete e coerenti: senza, la release non parte o indica file sbagliati', () => {
  const { version } = JSON.parse(text('package.json')) as { version: string }, lock = JSON.parse(text('package-lock.json')) as { version: string; packages: Record<string, { version: string }> };
  expect([lock.version, lock.packages[''].version]).toEqual([version, version]);
  const files = text(`docs/note/v${version}.md`).match(/Locarno3D-[\w.-]+\.(exe|dmg)/g);
  expect(files).toEqual(['win-x64.exe', 'mac-arm64.dmg', 'mac-x64.dmg'].map((f) => `Locarno3D-${version}-${f}`));
});
