import { rm, mkdir, copyFile } from 'node:fs/promises';
import { build as esbuild } from 'esbuild';
import { build as viteBuild } from 'vite';

await rm('dist', { recursive: true, force: true });
await mkdir('dist/assets', { recursive: true });
await copyFile('public/manifest.json', 'dist/manifest.json');
await esbuild({
  entryPoints: { background: 'src/background/index.ts', content: 'src/content/index.ts' },
  outdir: 'dist/assets',
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'chrome116',
  sourcemap: false,
  minify: false,
});
await viteBuild();
