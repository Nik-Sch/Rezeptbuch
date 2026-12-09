import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { execSync } from 'child_process';

/** APP_VERSION (docker/CI builds have no .git), else `<sha>[-dirty]` from git. */
function appVersion(): string {
  if (process.env.APP_VERSION) {
    return process.env.APP_VERSION;
  }
  try {
    const head = execSync('git rev-parse --short HEAD').toString().trim();
    const dirty = execSync('git status --porcelain').toString().trim() !== '';
    return dirty ? `${head}-dirty` : head;
  } catch {
    return 'unknown';
  }
}

// https://vitejs.dev/config/
export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(appVersion()),
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      devOptions: { enabled: true },
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'service-worker.ts',
      // the fonts too, so the app looks the same offline
      injectManifest: { globPatterns: ['**/*.{js,css,html,woff2}'] },
      // public/manifest.json is the app manifest
      manifest: false,
    }),
  ],
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:3040/',
        changeOrigin: true,
        ws: true,
        secure: false,
      },
    },
  },
});
