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
export default defineConfig(() => {
  return {
    base: './',
    define: {
      __APP_VERSION__: JSON.stringify('2.9.22-offline'),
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
