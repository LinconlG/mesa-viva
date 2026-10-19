import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  plugins: [react()],
  resolve: { alias: {
    '@domain': fileURLToPath(new URL('../../packages/domain/src', import.meta.url)),
    '@mesa-viva/protocol': fileURLToPath(new URL('../../packages/protocol/src/index.ts', import.meta.url))
  } },
  build: { outDir: '../../dist', emptyOutDir: true },
  server: { port: 5173, proxy: { '/api': 'http://localhost:3000', '/socket.io': { target: 'http://localhost:3000', ws: true } } }
});
