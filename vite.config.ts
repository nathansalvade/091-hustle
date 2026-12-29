import { defineConfig } from 'vitest/config';
import { version } from './package.json';

// base relativa: la stessa build gira nel browser e dentro Electron, senza internet
export default defineConfig({ base: './', define: { __VERSIONE__: JSON.stringify(version) }, build: { target: 'es2022', chunkSizeWarningLimit: 4000 }, test: { testTimeout: 20000 } });
