/// <reference types="vitest/config" />

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png', 'apple-touch-icon-180x180.png'],
      workbox: {
        // Firebase Hosting's reserved paths (the Google sign-in handler) must reach the network.
        navigateFallbackDenylist: [/^\/__\//],
        // Push and notification-click handlers for reminders (docs/SPEC-reminders.md).
        importScripts: ['push-sw.js'],
      },
      manifest: {
        name: 'Statline',
        short_name: 'Statline',
        description: 'Workout windows, ranked stats, and XP rings for real training.',
        theme_color: '#0d0d10',
        background_color: '#0d0d10',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  test: {
    include: ['src/**/*.test.ts'],
  },
});
