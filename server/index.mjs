import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { fileURLToPath } from 'node:url';
import { Library } from './library.mjs';
import { createApp } from './app.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const library = new Library({ cwd: process.env.WORKBENCH_PROJECT || root, dataDir: process.env.WORKBENCH_DATA_DIR || path.join(root, '.local') });
const production = process.argv.includes('--production');
const app = createApp(library, { production });
const server = http.createServer(app);
let vite;
if (production) {
  app.use(express.static(path.join(root, 'dist')));
  app.get('/{*path}', (_request, response) => response.sendFile(path.join(root, 'dist', 'index.html')));
} else {
  const { createServer } = await import('vite');
  vite = await createServer({ root, server: { middlewareMode: true, hmr: { server } }, appType: 'spa' });
  app.use(vite.middlewares);
}

let port = Number(process.env.PORT || 4317);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('PORT must be an integer between 1024 and 65535.');
const lastPort = Math.min(port + 100, 65535);
while (true) {
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', () => { server.off('error', reject); resolve(); });
    });
    break;
  } catch (error) {
    if (error.code !== 'EADDRINUSE' || port >= lastPort) throw error;
    port++;
  }
}
console.log(`\n  Agent Workbench  http://127.0.0.1:${port}\n  Local filesystem access. Bound to loopback only.\n`);
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, async () => {
  await vite?.close();
  server.close(() => process.exit(0));
});