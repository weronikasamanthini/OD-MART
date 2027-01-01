import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';

/**
 * Dedicated 100% Offline Standalone Vite Build Config
 * Outputs static relative-path bundle into dist-offline/ for:
 *   - Electron (Windows PC .exe installer & portable .exe)
 *   - Capacitor (Android .apk installer)
 *
 * Does NOT affect the normal online app or VitePWA config.
 */
import fs from 'fs';

const OFFLINE_PATCH_VERSION = '2.9.25';

export default defineConfig(() => {
  return {
    base: './',
    define: {
      __OFFLINE_STANDALONE__: 'true',
      __APP_VERSION__: JSON.stringify(`${OFFLINE_PATCH_VERSION}-offline`),
      __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
      'import.meta.env.VITE_OFFLINE_ONLY': JSON.stringify('true'),
    },
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'offline-pwa-register-stub',
        resolveId(id) {
          if (id === 'virtual:pwa-register') return '\0virtual:pwa-register';
        },
        load(id) {
          if (id === '\0virtual:pwa-register') {
            return 'export function registerSW() { return () => Promise.resolve(); }';
          }
        },
      },
      {
        name: 'offline-patch-meta',
        closeBundle() {
          const outDir = path.resolve(__dirname, 'dist-offline');
          if (!fs.existsSync(outDir)) {
            fs.mkdirSync(outDir, { recursive: true });
          }
          const meta = {
            appId: 'com.odmart.pos.offline',
            version: OFFLINE_PATCH_VERSION,
            builtAt: new Date().toISOString(),
          };
          fs.writeFileSync(
            path.join(outDir, 'patch-meta.json'),
            JSON.stringify(meta, null, 2) + '\n',
            'utf8'
          );
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      outDir: 'dist-offline',
      emptyOutDir: true,
      assetsDir: 'assets',
      rollupOptions: {
        output: {
          entryFileNames: 'assets/[name]-[hash].js',
          chunkFileNames: 'assets/[name]-[hash].js',
          assetFileNames: 'assets/[name]-[hash].[ext]',
        },
      },
    },
  };
});
