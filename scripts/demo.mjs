import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import express from 'express';
import { fileURLToPath } from 'node:url';
import { Library } from '../server/library.mjs';
import { createApp } from '../server/app.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
await fs.access(path.join(root, 'dist', 'index.html')).catch(() => { throw new Error('Run npm run build before npm run demo.'); });
const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-demo-'));
const project = path.join(temporary, 'sample-store');
const global = path.join(temporary, 'personal', 'agents');
await fs.mkdir(path.join(project, '.github', 'skills', 'unit-testing'), { recursive: true });
await fs.mkdir(global, { recursive: true });
await fs.writeFile(path.join(global, 'reviewer.agent.md'), '---\nname: Code reviewer\ndescription: Review a proposed change for correctness and clarity.\n---\n\n# Code review\n\nRead the change, verify behavior, and report actionable findings.\n');
await fs.writeFile(path.join(project, '.github', 'skills', 'unit-testing', 'SKILL.md'), '---\nname: unit-testing\ndescription: Use when adding focused unit tests for a change.\n---\n\n# Unit testing\n\n1. Reproduce the behavior.\n2. Add a focused assertion.\n3. Run the affected tests.\n');
const library = new Library({ cwd: project, home: temporary, dataDir: path.join(temporary, 'state'), globalSources: [{ name: 'Demo agents', path: global }], extensionRoots: [] });
const app = createApp(library, { production: true });
app.use(express.static(path.join(root, 'dist')));
const server = http.createServer(app);
await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
console.log(`Synthetic demo only: http://127.0.0.1:${server.address().port}`);
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
  server.closeAllConnections();
  server.close(async () => { await fs.rm(temporary, { recursive: true, force: true }); process.exit(0); });
});