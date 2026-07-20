import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { cpSync, existsSync } from 'node:fs';
import type { Plugin } from 'vite';

const root = path.dirname(fileURLToPath(import.meta.url));

function copyExtensionLocales(): Plugin {
  return {
    name: 'copy-extension-locales',
    closeBundle() {
      const source = path.resolve(root, '_locales');
      if (!existsSync(source)) return;
      cpSync(source, path.resolve(root, 'dist/_locales'), { recursive: true });
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), copyExtensionLocales()],
  resolve: {
    alias: {
      '@core': path.resolve(root, 'src/core'),
      '@rules': path.resolve(root, 'src/rules'),
      '@storage': path.resolve(root, 'src/storage'),
      '@permissions': path.resolve(root, 'src/permissions'),
      '@import-export': path.resolve(root, 'src/import-export'),
      '@shared': path.resolve(root, 'src/shared'),
      '@i18n': path.resolve(root, 'src/i18n'),
    },
  },
  define: {
    __DEV__: JSON.stringify(mode === 'development'),
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: mode === 'development',
    minify: mode !== 'development',
    modulePreload: false,
    rollupOptions: {
      input: {
        popup: path.resolve(root, 'popup.html'),
        options: path.resolve(root, 'options.html'),
        'service-worker': path.resolve(root, 'src/background/service-worker.ts'),
      },
      output: {
        entryFileNames: (chunk) =>
          chunk.name === 'service-worker' ? 'service-worker.js' : 'assets/[name]-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
  },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
  },
}));
