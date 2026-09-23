import express from 'express';
import { LibraryError } from './library.mjs';

export function createApp(library, { production = false } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use((request, response, next) => {
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(request.hostname)) return response.status(403).json({ error: 'Only localhost is allowed.' });
    const origin = request.headers.origin;
    if (origin && origin !== `http://${request.headers.host}`) return response.status(403).json({ error: 'Cross-origin requests are not allowed.' });
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('X-Frame-Options', 'DENY');
    if (production) response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    next();
  });
  app.use('/api', (request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    if (request.headers['x-agent-workbench'] !== 'local') return response.status(403).json({ error: 'Local app header required.' });
    next();
  });
  app.use(express.json({ limit: '1100kb' }));
  app.use('/api', (request, response, next) => {
    if (['POST', 'PUT'].includes(request.method) && (!request.body || typeof request.body !== 'object' || Array.isArray(request.body))) return response.status(400).json({ error: 'A JSON object is required.' });
    next();
  });
  app.get('/api/catalog', async (_request, response) => response.json(await library.catalog()));
  app.post('/api/projects', async (request, response) => response.status(201).json(await library.addProject(request.body.path)));
  app.delete('/api/projects/:id', async (request, response) => {
    await library.removeProject(request.params.id);
    response.json({ ok: true });
  });
  app.post('/api/sources', async (request, response) => {
    await library.addFolder(request.body.path);
    response.status(201).json({ ok: true });
  });
  app.delete('/api/sources/:id', async (request, response) => {
    await library.removeFolder(request.params.id);
    response.json({ ok: true });
  });
  app.post('/api/items', async (request, response) => response.status(201).json(await library.create(request.body)));
  app.put('/api/items/:id', async (request, response) => response.json(await library.change(request.params.id, request.body.version, 'save', request.body.content)));
  app.post('/api/items/:id/:action', async (request, response) => response.json(await library.change(request.params.id, request.body.version, request.params.action)));
  app.use('/api', (_request, response) => response.status(404).json({ error: 'API route not found.' }));
  app.use((error, _request, response, _next) => {
    const status = error instanceof LibraryError ? error.status : error.status || 500;
    if (status === 500) console.error(error);
    response.status(status).json({ error: status === 500 ? 'The operation failed. Check folder permissions and the server log.' : error.message });
  });
  return app;
}