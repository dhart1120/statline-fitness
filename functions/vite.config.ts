import { defineConfig } from 'vite';

// Bundles the function with the app's engine inlined (../src/engine, ../src/data/migrate.ts).
// Packages in functions/node_modules stay external; Cloud Build installs them from package.json.
export default defineConfig({
  build: {
    ssr: 'src/index.ts',
    outDir: 'lib',
    emptyOutDir: true,
    target: 'node24',
  },
});
