import { defineConfig } from 'vite';

// base relativa: la stessa build gira nel browser e dentro Electron, senza internet
export default defineConfig({ base: './', build: { target: 'es2022', chunkSizeWarningLimit: 4000 } });
