import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { offline } from './offline.ts';
import vercel from './vercel.json' with { type: 'json' };

// `npm run preview` and the Playwright tests get the security rules of the live site, so a rule that breaks something shows up there.
const headers = Object.fromEntries(vercel.headers[0].headers.map(({ key, value }) => [key, value]));

// `--mode single` puts the whole app in one HTML file, for hosts that serve a single page.
export default defineConfig(({ mode }) => {
  const single = mode === 'single';
  return {
    base: './',
    plugins: [react(), single ? viteSingleFile() : offline()],
    publicDir: single ? false : 'public',
    build: { outDir: single ? 'dist-single' : 'dist' },
    preview: { headers },
  };
});
