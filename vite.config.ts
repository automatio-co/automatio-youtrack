import react from '@vitejs/plugin-react';
import {defineConfig} from 'vite';

// public/ holds what YouTrack reads as it is (manifest, settings, backend). The dialog is built next to it.
export default defineConfig({
  root: 'src',
  publicDir: '../public',
  base: './',
  plugins: [react()],
  build: {outDir: '../dist', emptyOutDir: true, target: 'esnext', modulePreload: false, assetsDir: 'widgets/assets', rollupOptions: {input: 'src/widgets/ask/index.html'}}
});
