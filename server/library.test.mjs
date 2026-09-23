import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { Library, inspect, activeCodeInstall } from './library.mjs';

async function fixture(context) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-workbench-'));
  context.after(() => fs.rm(root, { recursive: true, force: true }));
  const project = path.join(root, 'project');
  const global = path.join(root, 'global', 'agents');
  await fs.mkdir(path.join(project, '.github', 'skills', 'testing'), { recursive: true });
  await fs.mkdir(global, { recursive: true });
  await fs.writeFile(path.join(global, 'review.agent.md'), '---\nname: Reviewer\ndescription: Check changes\ntools: [read, search]\n---\n\nReview carefully.');
  await fs.writeFile(path.join(project, '.github', 'skills', 'testing', 'SKILL.md'), '---\nname: testing\ndescription: Run tests\n---\n\nRun the suite.');
  const library = new Library({ cwd: project, home: root, dataDir: path.join(root, 'state'), globalSources: [{ name: 'Global agents', path: global }], extensionRoots: [] });
  return { library, project, root, global };
}

test('discovers project skills and global agents with real metadata', async context => {
  const { library } = await fixture(context);
  const catalog = await library.catalog();
  assert.equal(catalog.items.length, 2);
  assert.equal(catalog.items.find(item => item.kind === 'skill').scope, 'project');
  const agent = catalog.items.find(item => item.kind === 'agent');
  assert.equal(agent.name, 'Reviewer');
  assert.deepEqual(agent.tools, ['read', 'search']);
  assert.equal(agent.scope, 'global');
});

test('custom parent folders skip repository boundaries instead of classifying projects as global', async context => {
  const { library, root } = await fixture(context);
  const parent = path.join(root, 'repositories');
  const repository = path.join(parent, 'another-project');
  await fs.mkdir(path.join(repository, '.git'), { recursive: true });
  await fs.mkdir(path.join(repository, '.github', 'agents'), { recursive: true });
  await fs.writeFile(path.join(repository, '.github', 'agents', 'other.agent.md'), 'Other agent');
  await library.addFolder(parent);
  let catalog = await library.catalog();
  assert.equal(catalog.items.some(item => item.name === 'other'), false);
  assert.equal(catalog.sources.find(source => source.custom).scope, 'custom');
  assert.ok(catalog.warnings.some(warning => warning.includes('Repository boundary')));
  const project = await library.addProject(repository);
  catalog = await library.catalog();
  assert.equal(catalog.items.find(item => item.name === 'other').projectId, project.id);
});

test('marks exact copies and linked worktree projects without removing files', async context => {
  const { library, root, project } = await fixture(context);
  const worktree = path.join(root, 'feature-worktree');
  const gitDir = path.join(project, '.git', 'worktrees', 'feature');
  await fs.mkdir(gitDir, { recursive: true });
  await fs.mkdir(worktree);
  await fs.writeFile(path.join(gitDir, 'commondir'), '../..');
  await fs.writeFile(path.join(worktree, '.git'), `gitdir: ${gitDir}`);
  await fs.writeFile(path.join(worktree, 'AGENTS.md'), '# Same guidance');
  await fs.writeFile(path.join(project, 'AGENTS.md'), '# Same guidance');
  const connected = await library.addProject(worktree);
  const catalog = await library.catalog();
  assert.equal(catalog.projects.find(value => value.id === connected.id).isWorktree, true);
  const copies = catalog.items.filter(item => item.content === '# Same guidance');
  assert.equal(copies.length, 2);
  assert.ok(copies.every(item => item.duplicateIds.length === 1));
  assert.equal(copies.filter(item => item.isWorktree).length, 1);
});

test('save reuses the index but still rejects external modifications', async context => {
  const { library } = await fixture(context);
  const item = (await library.catalog()).items.find(value => value.kind === 'agent');
  library.scanCatalog = async () => { throw new Error('Unexpected full scan'); };
  await fs.appendFile(item.path, '\nExternal change');
  await assert.rejects(library.change(item.id, item.version, 'save', 'New content'), error => error.status === 409);
  await fs.writeFile(item.path, item.content);
  await library.change(item.id, item.version, 'save', `${item.content}\nSaved`);
  assert.equal(await fs.readFile(item.path, 'utf8'), `${item.content}\nSaved`);
});

test('a cached item cannot be edited after its project is disconnected', async context => {
  const { library } = await fixture(context);
  const catalog = await library.catalog();
  const item = catalog.items.find(value => value.scope === 'project');
  await library.removeProject(item.projectId);
  await assert.rejects(library.change(item.id, item.version, 'save', item.content), error => error.status === 404);
});

test('custom writable parent cannot bypass installed-content protection', async context => {
  const { library, root, global } = await fixture(context);
  library.globalSources[0].readonly = true;
  await library.addFolder(path.dirname(global));
  const catalog = await library.catalog();
  const agent = catalog.items.find(item => item.kind === 'agent');
  assert.equal(agent.readonly, true);
  const parent = catalog.sources.find(source => source.custom);
  await assert.rejects(library.create({ sourceId: parent.id, kind: 'agent', slug: 'bypass' }), error => error.status === 403);
  assert.equal(await fs.stat(path.join(root, 'global', 'agents', 'bypass.agent.md')).catch(() => null), null);
});

test('discovers nested resources with project-relative paths and skips generated and worktree folders', async context => {
  const { library, project } = await fixture(context);
  for (const directory of ['src/service/.github/agents', 'tools/workflows/release', 'node_modules/ignored', '.ado-pr-worktrees/ignored', 'bin/ignored']) {
    await fs.mkdir(path.join(project, directory), { recursive: true });
    await fs.writeFile(path.join(project, directory, 'SKILL.md'), '---\nname: nested\n---\n');
  }
  await fs.writeFile(path.join(project, 'src/service/AGENTS.md'), '# Service guidance');
  const catalog = await library.catalog();
  const paths = catalog.items.filter(item => item.scope === 'project').map(item => item.projectRelativePath);
  assert.deepEqual(paths.sort(), ['.github/skills/testing/SKILL.md', 'src/service/.github/agents/SKILL.md', 'src/service/AGENTS.md', 'tools/workflows/release/SKILL.md'].sort());
  assert.ok(catalog.items.filter(item => item.scope === 'project').every(item => item.projectId === catalog.projects[0].id));
  const nested = catalog.items.find(item => item.projectRelativePath === 'src/service/AGENTS.md');
  const archived = await library.change(nested.id, nested.version, 'archive');
  assert.ok((await library.catalog()).items.find(item => item.id === archived.id)?.archived);
});

test('separately connected child project owns its files without duplicates', async context => {
  const { library, project } = await fixture(context);
  const childPath = path.join(project, 'packages', 'child');
  await fs.mkdir(path.join(childPath, '.github', 'agents'), { recursive: true });
  await fs.writeFile(path.join(childPath, '.github', 'agents', 'helper.agent.md'), '---\nname: helper\n---\n');
  const child = await library.addProject(childPath);
  const catalog = await library.catalog();
  const matching = catalog.items.filter(item => item.name === 'helper');
  assert.equal(matching.length, 1);
  assert.equal(matching[0].projectId, child.id);
  assert.equal(matching[0].projectRelativePath, '.github/agents/helper.agent.md');
});

test('creates, saves, rejects stale versions, archives and restores', async context => {
  const { library } = await fixture(context);
  let catalog = await library.catalog();
  const source = catalog.sources.find(item => item.scope === 'project' && item.path.endsWith('.github'));
  const created = await library.create({ sourceId: source.id, kind: 'agent', slug: 'my-agent', description: 'Use when reviewing: code' });
  catalog = await library.catalog();
  const item = catalog.items.find(value => value.id === created.id);
  assert.equal(item.description, 'Use when reviewing: code');
  const result = await library.change(item.id, item.version, 'save', `${item.content}New instructions.\n`);
  const backups = await fs.readdir(path.join(library.dataDir, 'backups', item.id));
  assert.equal(backups.length, 1);
  assert.equal(await fs.readFile(path.join(library.dataDir, 'backups', item.id, backups[0]), 'utf8'), item.content);
  await assert.rejects(library.change(item.id, item.version, 'save', 'stale'), error => error.status === 409);
  const archived = await library.change(item.id, result.version, 'archive');
  const archivedItem = (await library.catalog()).items.find(value => value.id === archived.id);
  assert.equal(archivedItem.archived, true);
  const restored = await library.change(archivedItem.id, archivedItem.version, 'restore');
  assert.equal(restored.id, item.id);
});

test('rejects traversal, invalid YAML, and duplicate creation', async context => {
  const { library } = await fixture(context);
  const catalog = await library.catalog();
  const source = catalog.sources[0];
  await assert.rejects(library.create({ sourceId: source.id, kind: 'agent', slug: '../escape' }));
  await assert.rejects(library.create({ sourceId: source.id, kind: 'agent', slug: 'review' }), error => error.status === 409);
  const agent = catalog.items.find(item => item.kind === 'agent');
  await assert.rejects(library.change(agent.id, agent.version, 'save', '---\nname: [oops\n---\n'));
  assert.equal((await library.catalog()).items.find(item => item.id === agent.id).version, agent.version);
});

test('read-only sources cannot be edited or created in', async context => {
  const { library } = await fixture(context);
  library.globalSources[0].readonly = true;
  const catalog = await library.catalog();
  const agent = catalog.items.find(item => item.kind === 'agent');
  await assert.rejects(library.change(agent.id, agent.version, 'save', 'changed'), error => error.status === 403);
  await assert.rejects(library.create({ sourceId: agent.sourceId, kind: 'agent', slug: 'new' }), error => error.status === 403);
});

test('connected projects persist and disconnect without deleting files', async context => {
  const { library, root } = await fixture(context);
  const folder = path.join(root, 'second');
  await fs.mkdir(folder);
  const project = await library.addProject(folder);
  await assert.rejects(library.addProject(folder), error => error.status === 409);
  assert.equal((await library.catalog()).projects.length, 2);
  await library.removeProject(project.id);
  assert.equal((await library.catalog()).projects.length, 1);
  assert.equal((await fs.stat(folder)).isDirectory(), true);
});

test('malformed frontmatter stays visible with a diagnostic', () => {
  assert.ok(inspect('---\nname: [broken\n---\nbody', 'fallback').issue);
  assert.equal(inspect('---\n- value\n---\nbody', 'fallback').name, 'fallback');
  assert.ok(inspect('---\nname: missing end', 'fallback').issue);
});

test('archive never overwrites an existing destination', async context => {
  const { library } = await fixture(context);
  const agent = (await library.catalog()).items.find(item => item.kind === 'agent');
  await fs.writeFile(`${agent.path}.archived`, 'previous archive');
  await assert.rejects(library.change(agent.id, agent.version, 'archive'), error => error.status === 409);
  assert.equal(await fs.readFile(agent.path, 'utf8'), agent.content);
});

test('project-root instructions remain discoverable after archive and restore', async context => {
  const { library, project } = await fixture(context);
  await fs.writeFile(path.join(project, 'AGENTS.md'), '# Project instructions\n');
  const item = (await library.catalog()).items.find(value => value.path.endsWith('AGENTS.md'));
  const archived = await library.change(item.id, item.version, 'archive');
  const archivedItem = (await library.catalog()).items.find(value => value.id === archived.id);
  assert.equal(archivedItem.archived, true);
  const restored = await library.change(archived.id, archivedItem.version, 'restore');
  assert.equal(restored.id, item.id);
});

test('selects the active VS Code install instead of stale versions', async context => {
  const { root } = await fixture(context);
  const install = path.join(root, 'Code');
  await fs.mkdir(path.join(install, 'aaa111'), { recursive: true });
  await fs.mkdir(path.join(install, 'bbb222'), { recursive: true });
  await fs.utimes(path.join(install, 'aaa111'), new Date('2020-01-01'), new Date('2020-01-01'));
  assert.equal(await activeCodeInstall(install, ''), path.join(install, 'bbb222'));
  assert.equal(await activeCodeInstall(install, path.join(install, 'aaa111', 'resources', 'app', 'extensions', 'git', 'askpass.js')), path.join(install, 'aaa111'));
});

test('custom sources can be disconnected without removing their files', async context => {
  const { library, root } = await fixture(context);
  const folder = path.join(root, 'custom-skills');
  await fs.mkdir(folder);
  await fs.writeFile(path.join(folder, 'SKILL.md'), '---\nname: custom\n---\n');
  await library.addFolder(folder);
  const source = (await library.catalog()).sources.find(value => value.custom);
  assert.equal(source.custom, true);
  await library.removeFolder(source.id);
  assert.equal((await library.catalog()).sources.some(value => value.id === source.id), false);
  assert.equal((await fs.stat(path.join(folder, 'SKILL.md'))).isFile(), true);
});

test('directory links are not followed for discovery or writes', async context => {
  const { library, project, root } = await fixture(context);
  const outside = path.join(root, 'outside');
  await fs.mkdir(outside);
  await fs.writeFile(path.join(outside, 'hidden.agent.md'), 'Hidden');
  const link = path.join(project, '.github', 'agents');
  try { await fs.symlink(outside, link, 'junction'); }
  catch (error) { if (error.code === 'EPERM') { context.skip('Symlink creation unavailable'); return; } throw error; }
  const catalog = await library.catalog();
  assert.equal(catalog.items.some(item => item.name === 'hidden'), false);
  const source = catalog.sources.find(value => value.scope === 'project' && value.path.endsWith(`${path.sep}.github`));
  await assert.rejects(library.create({ sourceId: source.id, kind: 'agent', slug: 'escape' }), error => error.status === 403);
  assert.deepEqual(await fs.readdir(outside), ['hidden.agent.md']);
});