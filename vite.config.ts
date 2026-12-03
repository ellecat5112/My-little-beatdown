import { defineConfig } from 'vite';

// The renderer is a plain TypeScript + Canvas app. `base: './'` keeps every
// asset URL relative so the same build works from the Electron `app://`
// protocol, from a static web server, and from `vite preview`.
export default defineConfig({
  base: './',
  publicDir: 'public',
  build: {
    outDir: 'dist',
    // Keep compiled code apart from the bundled data in public/assets/.
    assetsDir: 'bundle',
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: true,
  },
  server: { port: 5173, strictPort: true },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
} as any);
