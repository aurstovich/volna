import { context } from 'esbuild';
import { spawn } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'vite';

const require = createRequire(import.meta.url);

// 1. Build main + preload once, then keep watching. The first rebuild is
// awaited so Electron never reads a half-written bundle.
await rm('out/main', { recursive: true, force: true });
await rm('out/preload', { recursive: true, force: true });

const ctx = await context({
  entryPoints: ['src/main/index.ts', 'src/preload/index.ts'],
  outdir: 'out',
  outbase: 'src',
  entryNames: '[dir]/index',
  outExtension: { '.js': '.cjs' },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron'],
  sourcemap: true,
  alias: { '@shared': './src/shared' },
  logLevel: 'info'
});
await ctx.rebuild();
await ctx.watch();

// 2. Start the renderer dev server.
const server = await createServer({ server: { port: 5173, strictPort: true } });
await server.listen();
const url = server.resolvedUrls?.local?.[0] ?? 'http://localhost:5173/';
console.log(`[volna] renderer: ${url}`);

// 3. Launch Electron with the dev server URL.
const electronBinary = require('electron');
const child = spawn(electronBinary, ['.'], {
  stdio: 'inherit',
  env: { ...process.env, VITE_DEV_SERVER_URL: url }
});

const shutdown = async (code = 0) => {
  try {
    await ctx.dispose();
  } catch {}
  try {
    await server.close();
  } catch {}
  process.exit(code);
};

child.on('close', (code) => shutdown(code ?? 0));
process.on('SIGINT', () => {
  child.kill();
  shutdown(0);
});
