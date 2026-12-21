import { build } from 'esbuild';
import { rm } from 'node:fs/promises';

await rm('out/main', { recursive: true, force: true });
await rm('out/preload', { recursive: true, force: true });

await build({
  entryPoints: ['src/main/index.ts'],
  outfile: 'out/main/index.cjs',
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron'],
  sourcemap: true,
  alias: { '@shared': './src/shared' },
  logLevel: 'info'
});

await build({
  entryPoints: ['src/preload/index.ts'],
  outfile: 'out/preload/index.cjs',
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron'],
  sourcemap: true,
  alias: { '@shared': './src/shared' },
  logLevel: 'info'
});
