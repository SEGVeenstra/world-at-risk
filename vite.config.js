import { defineConfig } from 'vite';

// Op GitHub Pages draait de site onder /world-at-risk/; lokaal (npm run dev) gewoon op /.
export default defineConfig(({ command, isPreview }) => ({
  base: command === 'build' || isPreview ? '/world-at-risk/' : '/',
}));
