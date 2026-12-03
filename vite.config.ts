import { readFileSync } from 'fs';
import { defineConfig } from 'vite';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

// The renderer is a plain TypeScript + Canvas app. `base: './'` keeps every
// asset URL relative so the same build works from the Electron `app://`
// protocol, from a static web server, and from `vite preview`.
export default defineConfig({
  base: './',
  // The app version shown in menus and crash reports (the desktop build also reads it from Electron).
  define: { __APP_VERSION__: JSON.stringify(pkg.version), __DEV_BUILD__: JSON.stringify(process.env.MLB_DEV_BUILD === '1') },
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
