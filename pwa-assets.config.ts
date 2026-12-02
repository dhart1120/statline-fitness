import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config';

// Full-bleed square source: iOS and Android apply their own rounded mask.
// The bars sit inside the maskable safe zone, so no padding is needed.
export default defineConfig({
  preset: {
    ...minimal2023Preset,
    transparent: { ...minimal2023Preset.transparent, padding: 0 },
    maskable: { ...minimal2023Preset.maskable, padding: 0 },
    apple: { ...minimal2023Preset.apple, padding: 0 },
  },
  images: ['assets/icon-fullbleed.svg'],
});
