import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { parseDocument, stringify } from 'yaml';
import { parse as parseJsonc } from 'jsonc-parser';

const ignored = new Set(['node_modules', '.git', '.venv', 'dist', 'build', 'migration-backup', '.local', '.ado-pr-worktrees', '.worktrees', 'bin', 'obj', 'coverage', 'test-results', 'playwright-report', '__blobstorage__', '__queuestorage__']);
const limit = 1024 * 1024;
export const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const identifier = value => hash(value).slice(0, 20);
const normalized = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
const exists = async value => fs.stat(value).then(stat => stat.isDirectory()).catch(() => false);
const contains = (parent, child) => {
  const relative = path.relative(normalized(parent), normalized(child));
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
};

export async function activeCodeInstall(install, askpass = process.env.VSCODE_GIT_ASKPASS_MAIN) {
  if (askpass) {
    const marker = `${path.sep}resources${path.sep}app${path.sep}`;
    const index = path.normalize(askpass).indexOf(marker);
    if (index >= 0) return path.normalize(askpass).slice(0, index);
  }
  if (await exists(path.join(install, 'resources', 'app'))) return install;
  const entries = await fs.readdir(install, { withFileTypes: true }).catch(() => []);
  const versions = await Promise.all(entries.filter(entry => entry.isDirectory() && /^[a-f0-9]+$/.test(entry.name)).map(async entry => {
    const folder = path.join(install, entry.name);
    return { folder, modified: (await fs.stat(folder)).mtimeMs };
  }));
  return versions.sort((first, second) => second.modified - first.modified)[0]?.folder;
}

export class LibraryError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

export function inspect(content, fallback) {
  const match = content.replace(/^\uFEFF/, '').match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  let metadata = {};
  let issue = '';
  if (match) {
    const doc = parseDocument(match[1]);
    if (doc.errors.length) issue = doc.errors[0].message;
    else {
      try {
        const value = doc.toJS({ maxAliasCount: 50 });
        if (value && typeof value === 'object' && !Array.isArray(value)) metadata = value;
        else issue = 'Frontmatter must be a YAML mapping.';
      } catch (error) { issue = error.message; }
    }
  } else if (content.replace(/^\uFEFF/, '').startsWith('---')) issue = 'Frontmatter is missing its closing delimiter.';
  const text = value => typeof value === 'string' ? value : '';
  return {
    name: text(metadata.name) || fallback,
    description: text(metadata.description),
    model: Array.isArray(metadata.model) ? metadata.model.join(', ') : text(metadata.model),
    tools: Array.isArray(metadata.tools) ? metadata.tools.map(String) : [],
    metadata,
    body: match ? content.replace(/^\uFEFF/, '').slice(match[0].length) : content,
    issue,
  };
}

function kindOf(file) {
  const filename = path.basename(file).replace(/\.archived$/, '');
  if (filename === 'SKILL.md') return 'skill';
  if (filename.endsWith('.agent.md')) return 'agent';
  if (filename.endsWith('.instructions.md') || filename === 'copilot-instructions.md' || filename === 'AGENTS.md') return 'instruction';
  if (filename.endsWith('.prompt.md')) return 'prompt';
  if (path.basename(path.dirname(file)) === 'agents' && filename.endsWith('.md') && filename !== 'README.md') return 'agent';
  return null;
}

export class Library {
  constructor({ home = os.homedir(), cwd = process.cwd(), dataDir = path.join(cwd, '.local'), globalSources, extensionRoots } = {}) {
    this.home = home;
    this.cwd = cwd;
    this.dataDir = dataDir;
    this.globalSources = globalSources;
    this.extensionRoots = extensionRoots;
    this.busy = false;
    this.snapshot = null;
    this.scan = null;
    this.generation = 0;
  }

  async config() {
    try { return JSON.parse(await fs.readFile(path.join(this.dataDir, 'projects.json'), 'utf8')); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return { projects: [{ id: identifier(normalized(this.cwd)), name: path.basename(this.cwd), path: this.cwd }], folders: [] };
    }
  }

  async writeConfig(config) {
    await fs.mkdir(this.dataDir, { recursive: true });
    const temporary = path.join(this.dataDir, 'projects.json.tmp');
    await fs.writeFile(temporary, JSON.stringify(config, null, 2));
    await fs.rename(temporary, path.join(this.dataDir, 'projects.json'));
    this.generation++;
    this.snapshot = null;
  }

  async exclusive(callback) {
    if (this.busy) throw new LibraryError('Another change is in progress. Please retry.', 409);
    this.busy = true;
    try { return await callback(); } finally { this.busy = false; }
  }

  expand(folder) {
    if (typeof folder !== 'string' || !folder.trim()) throw new LibraryError('Enter an absolute folder path.');
    const expanded = folder.replace(/^~(?=$|[\\/])/, this.home).replace(/\$\{userHome\}/g, this.home);
    if (!path.isAbsolute(expanded)) throw new LibraryError('Use an absolute folder path.');
    return path.resolve(expanded);
  }

  async addProject(folder) {
    return this.exclusive(async () => {
      const resolved = await fs.realpath(this.expand(folder)).catch(() => { throw new LibraryError('That folder does not exist.'); });
      if (!(await exists(resolved))) throw new LibraryError('Select a folder, not a file.');
      const config = await this.config();
      const roots = await Promise.all(config.projects.map(project => fs.realpath(project.path).catch(() => project.path)));
      if (roots.some(root => normalized(root) === normalized(resolved))) throw new LibraryError('This project is already connected.', 409);
      const project = { id: identifier(normalized(resolved)), name: path.basename(resolved), path: resolved };
      config.projects.push(project);
      await this.writeConfig(config);
      return project;
    });
  }

  async removeProject(id) {
    return this.exclusive(async () => {
      const config = await this.config();
      config.projects = config.projects.filter(project => project.id !== id);
      await this.writeConfig(config);
    });
  }

  async addFolder(folder) {
    return this.exclusive(async () => {
      const resolved = await fs.realpath(this.expand(folder)).catch(() => { throw new LibraryError('That folder does not exist.'); });
      if (!(await exists(resolved))) throw new LibraryError('Select a folder, not a file.');
      const config = await this.config();
      config.folders ||= [];
      if (config.folders.some(value => normalized(value) === normalized(resolved))) throw new LibraryError('This source is already connected.', 409);
      config.folders.push(resolved);
      await this.writeConfig(config);
    });
  }

  async removeFolder(id) {
    return this.exclusive(async () => {
      const config = await this.config();
      config.folders = (config.folders || []).filter(folder => identifier(normalized(folder)) !== id);
      await this.writeConfig(config);
    });
  }

  async sources() {
    const config = await this.config();
    config.projects = await Promise.all(config.projects.map(async project => {
      const root = await fs.realpath(project.path).catch(() => project.path);
      const git = await fs.lstat(path.join(root, '.git')).catch(() => null);
      const gitPointer = git?.isFile() ? await fs.readFile(path.join(root, '.git'), 'utf8').catch(() => '') : '';
      const gitDir = gitPointer.startsWith('gitdir: ') ? path.resolve(root, gitPointer.slice(8).trim()) : null;
      const isWorktree = Boolean(gitDir && await fs.stat(path.join(gitDir, 'commondir')).then(stat => stat.isFile()).catch(() => false));
      return { ...project, path: root, isWorktree };
    }));
    const sources = [];
    const add = (name, folder, scope = 'global', projectId = null, readonly = false, custom = false) => {
      if (sources.some(source => source.projectId === projectId && (normalized(source.path) === normalized(folder) || source.scope === scope && source.readonly === readonly && normalized(folder).startsWith(`${normalized(source.path)}${path.sep}`)))) return;
      sources.push({ id: identifier(normalized(folder)), name, path: folder, scope, projectId, readonly, custom });
    };
    if (this.globalSources) {
      for (const source of this.globalSources) add(source.name, source.path, 'global', null, source.readonly || false);
    } else {
      for (const directory of ['.copilot', '.agents', '.claude']) {
        for (const child of ['agents', 'skills', 'instructions', 'prompts']) add(`${directory}/${child}`, path.join(this.home, directory, child));
      }
      const codeUser = process.platform === 'win32' ? path.join(process.env.APPDATA || path.join(this.home, 'AppData', 'Roaming'), 'Code', 'User')
        : process.platform === 'darwin' ? path.join(this.home, 'Library', 'Application Support', 'Code', 'User') : path.join(this.home, '.config', 'Code', 'User');
      add('VS Code user prompts', path.join(codeUser, 'prompts'));
      const profiles = await fs.readdir(path.join(codeUser, 'profiles'), { withFileTypes: true }).catch(() => []);
      for (const profile of profiles.filter(entry => entry.isDirectory())) add(`VS Code profile ${profile.name}`, path.join(codeUser, 'profiles', profile.name, 'prompts'));
      const settingsFiles = [path.join(codeUser, 'settings.json'), ...profiles.filter(entry => entry.isDirectory()).map(entry => path.join(codeUser, 'profiles', entry.name, 'settings.json'))];
      for (const settingsFile of settingsFiles) {
        const settings = parseJsonc(await fs.readFile(settingsFile, 'utf8').catch(() => '{}')) || {};
        for (const key of ['chat.agentFilesLocations', 'chat.agentSkillsLocations', 'chat.instructionsFilesLocations', 'chat.promptFilesLocations']) {
          const locations = settings[key];
          if (!locations || typeof locations !== 'object') continue;
          for (const [folder, enabled] of Object.entries(locations)) {
            if (!enabled) continue;
            try { add('VS Code custom location', this.expand(folder)); } catch { continue; }
          }
        }
      }
      add('Copilot plugins', path.join(this.home, '.copilot', 'installed-plugins'), 'global', null, true);
    }
    for (const folder of config.folders || []) add(path.basename(folder), folder, 'custom', null, false, true);
    for (const project of config.projects) {
      for (const directory of ['.github', '.agents', '.claude']) add(`${project.name}/${directory}`, path.join(project.path, directory), 'project', project.id);
      const settings = parseJsonc(await fs.readFile(path.join(project.path, '.vscode', 'settings.json'), 'utf8').catch(() => '{}')) || {};
      for (const key of ['chat.agentFilesLocations', 'chat.agentSkillsLocations', 'chat.instructionsFilesLocations', 'chat.promptFilesLocations']) {
        for (const [folder, enabled] of Object.entries(settings[key] || {})) {
          if (enabled) add(`${project.name}/custom`, path.resolve(project.path, folder.replace(/\$\{workspaceFolder\}/g, project.path).replace(/^~(?=$|[\\/])/, this.home)), 'project', project.id);
        }
      }
      add(`${project.name}/hierarchy`, project.path, 'project', project.id);
    }
    const extensionRoots = this.extensionRoots || [path.join(this.home, '.vscode', 'extensions'), path.join(this.home, '.vscode-insiders', 'extensions')];
    for (const root of extensionRoots) {
      const extensions = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
      for (const extension of extensions.filter(entry => entry.isDirectory())) {
        const base = path.join(root, extension.name);
        for (const relative of ['skills', 'agents', 'prompts', 'src/copilot', 'dist/copilot', 'assets/prompts']) {
          if (await exists(path.join(base, relative))) add(extension.name, path.join(base, relative), 'extension', null, true);
        }
        const manifest = parseJsonc(await fs.readFile(path.join(base, 'package.json'), 'utf8').catch(() => '{}')) || {};
        for (const key of ['chatSkills', 'chatAgents', 'chatPromptFiles', 'chatInstructions']) {
          for (const contribution of manifest.contributes?.[key] || []) {
            if (typeof contribution.path === 'string') add(extension.name, path.resolve(base, contribution.path), 'extension', null, true);
          }
        }
      }
    }
    if (!this.extensionRoots && process.platform === 'win32') {
      const install = path.join(process.env.LOCALAPPDATA || path.join(this.home, 'AppData', 'Local'), 'Programs', 'Microsoft VS Code');
      const base = await activeCodeInstall(install);
      if (base) {
        const folder = path.join(base, 'resources', 'app', 'extensions', 'copilot', 'assets', 'prompts');
        if (await exists(folder)) add('VS Code built-in', folder, 'extension', null, true);
      }
    }
    for (const source of sources) source.path = await fs.realpath(source.path).catch(() => source.path);
    return { sources, projects: config.projects };
  }

  async catalog({ refresh = true } = {}) {
    if (!refresh && this.snapshot) return this.snapshot;
    if (this.scan) return this.scan;
    const generation = this.generation;
    this.scan = this.scanCatalog().then(catalog => {
      if (generation === this.generation) this.snapshot = catalog;
      return catalog;
    });
    try { return await this.scan; } finally { this.scan = null; }
  }

  async scanCatalog() {
    const { sources, projects } = await this.sources();
    const items = [];
    const warnings = [];
    const seen = new Set();
    const directories = new Set();
    const visit = async (filename, source, depth = 0) => {
      if (depth > 14) { warnings.push(`Scan depth limit reached: ${filename}`); return; }
      let stat;
      try { stat = await fs.lstat(filename); } catch (error) {
        if (error.code !== 'ENOENT') warnings.push(`Cannot read ${filename}: ${error.code}`);
        return;
      }
      if (stat.isSymbolicLink()) { warnings.push(`Symbolic link skipped: ${filename}`); return; }
      if (stat.isDirectory()) {
        if (directories.has(normalized(filename))) return;
        if (contains(this.dataDir, filename)) return;
        const owner = projects.find(project => project.id === source.projectId);
        const isRoot = owner && normalized(filename) === normalized(owner.path);
        const git = await fs.lstat(path.join(filename, '.git')).catch(() => null);
        if (git && !isRoot && source.scope !== 'extension') {
          warnings.push(`Repository boundary skipped; connect it as a project: ${filename}`);
          return;
        }
        directories.add(normalized(filename));
        const entries = await fs.readdir(filename, { withFileTypes: true }).catch(error => { warnings.push(`Cannot scan ${filename}: ${error.code}`); return []; });
        for (const entry of entries) {
          const child = path.join(filename, entry.name);
          if (!ignored.has(entry.name) && !entry.name.startsWith('migration-backup-') && (entry.isDirectory() || entry.isSymbolicLink() || kindOf(child))) await visit(child, source, depth + 1);
        }
        return;
      }
      const kind = kindOf(filename);
      if (!kind || !stat.isFile() || seen.has(normalized(filename))) return;
      seen.add(normalized(filename));
      if (stat.size > limit) { warnings.push(`File exceeds 1 MB: ${filename}`); return; }
      try {
        const content = await fs.readFile(filename, 'utf8');
        const fallback = kind === 'skill' ? path.basename(path.dirname(filename)) : path.basename(filename).replace(/\.(agent|instructions|prompt)\.md(?:\.archived)?$|\.md(?:\.archived)?$/g, '');
        const parsed = inspect(content, fallback);
        const project = projects.find(value => value.id === source.projectId);
        const projectRelativePath = project ? path.relative(project.path, filename).split(path.sep).join('/') : null;
        items.push({ id: identifier(normalized(filename)), sourceId: source.id, path: filename, relativePath: path.relative(source.path, filename) || path.basename(filename), projectRelativePath, isWorktree: project?.isWorktree || false, kind, scope: source.scope, projectId: source.projectId, readonly: source.readonly, archived: filename.endsWith('.archived'), modified: stat.mtime.toISOString(), version: hash(content), content, ...parsed });
      } catch (error) { warnings.push(`Cannot parse ${filename}: ${error.message}`); }
    };
    const orderedSources = [...sources].sort((first, second) => {
      if (first.readonly !== second.readonly) return first.readonly ? -1 : 1;
      const firstDepth = projects.find(project => project.id === first.projectId)?.path.length || 0;
      const secondDepth = projects.find(project => project.id === second.projectId)?.path.length || 0;
      return secondDepth - firstDepth;
    });
    for (const source of orderedSources) {
      await visit(source.path, source);
      source.available = await fs.stat(source.path).then(() => true).catch(() => false);
      source.count = items.filter(item => item.sourceId === source.id && !item.archived).length;
    }
    for (const source of sources) source.count = items.filter(item => item.sourceId === source.id && !item.archived).length;
    const copies = new Map();
    for (const item of items.filter(value => !value.archived)) {
      const key = `${item.kind}:${item.version}`;
      copies.set(key, [...(copies.get(key) || []), item.id]);
    }
    for (const item of items) item.duplicateIds = (copies.get(`${item.kind}:${item.version}`) || []).filter(id => id !== item.id);
    items.sort((first, second) => first.name.localeCompare(second.name));
    return { items, sources, projects, warnings, scannedAt: new Date().toISOString() };
  }

  async safePath(filename, source) {
    if (source.readonly) throw new LibraryError('Installed extension and plugin content is read-only.', 403);
    const sourceStat = await fs.stat(source.path).catch(() => null);
    const base = sourceStat?.isFile() ? path.dirname(source.path) : source.path;
    const relative = path.relative(base, filename);
    if (relative.startsWith('..') || path.isAbsolute(relative)) throw new LibraryError('File is outside its managed source.', 403);
    let current = path.resolve(filename);
    while (true) {
      const stat = await fs.lstat(current).catch(error => { if (error.code !== 'ENOENT') throw error; return null; });
      if (stat?.isSymbolicLink()) throw new LibraryError('Writing through symbolic links is not allowed.', 403);
      const parent = path.dirname(current);
      if (parent === current) break;
      current = parent;
    }
  }

  validate(content) {
    if (typeof content !== 'string' || Buffer.byteLength(content) > limit) throw new LibraryError('Content must be text smaller than 1 MB.');
    const parsed = inspect(content, '');
    if (parsed.issue) throw new LibraryError(parsed.issue);
  }

  async change(id, version, action, content) {
    return this.exclusive(async () => {
      const catalog = await this.catalog({ refresh: false });
      const item = catalog.items.find(value => value.id === id);
      if (!item) throw new LibraryError('File no longer exists. Refresh the library.', 404);
      const { sources } = await this.sources();
      const source = sources.find(value => value.id === item.sourceId && value.projectId === item.projectId);
      if (!source) throw new LibraryError('Source is no longer connected. Refresh the library.', 409);
      if (sources.some(value => value.readonly && contains(value.path, item.path))) throw new LibraryError('Installed content is read-only.', 403);
      await this.safePath(item.path, source);
      const current = await fs.readFile(item.path, 'utf8').catch(error => {
        if (error.code === 'ENOENT') throw new LibraryError('File no longer exists. Refresh the library.', 404);
        throw error;
      });
      if (hash(current) !== version) throw new LibraryError('This file changed on disk. Copy your edits, then reload it before saving.', 409);
      if (action === 'save') {
        if (item.archived) throw new LibraryError('Restore this file before editing.');
        this.validate(content);
        const backup = path.join(this.dataDir, 'backups', item.id);
        await fs.mkdir(backup, { recursive: true });
        await fs.writeFile(path.join(backup, `${Date.now()}-${crypto.randomUUID()}.md`), current, { flag: 'wx' });
        const temporary = path.join(path.dirname(item.path), `.${path.basename(item.path)}.${crypto.randomUUID()}.tmp`);
        try {
          await fs.writeFile(temporary, content, { flag: 'wx', mode: (await fs.stat(item.path)).mode });
          await this.safePath(item.path, source);
          if (hash(await fs.readFile(item.path, 'utf8')) !== version) throw new LibraryError('This file changed on disk during save. Your edits have not overwritten it.', 409);
          await fs.rename(temporary, item.path);
        } finally { await fs.unlink(temporary).catch(() => {}); }
        this.generation++;
        this.snapshot = null;
        return { id, version: hash(content) };
      }
      if (!['archive', 'restore'].includes(action)) throw new LibraryError('Unknown action.');
      if (action === 'archive' && item.archived || action === 'restore' && !item.archived) throw new LibraryError('File is already in that state.', 409);
      const destination = action === 'archive' ? `${item.path}.archived` : item.path.replace(/\.archived$/, '');
      await this.safePath(destination, source);
      await fs.copyFile(item.path, destination, 1).catch(error => {
        if (error.code === 'EEXIST') throw new LibraryError('A file already exists at the destination.', 409);
        throw error;
      });
      await fs.unlink(item.path);
      this.generation++;
      this.snapshot = null;
      return { id: identifier(normalized(destination)) };
    });
  }

  async create({ sourceId, kind, slug, description = '' }) {
    return this.exclusive(async () => {
      if (!['agent', 'skill', 'instruction', 'prompt'].includes(kind)) throw new LibraryError('Choose a valid file type.');
      if (typeof slug !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 80 || /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/.test(slug)) throw new LibraryError('Use a name with lowercase letters, numbers, and single hyphens (maximum 80 characters).');
      if (typeof description !== 'string' || description.length > 2000) throw new LibraryError('Description must be under 2,000 characters.');
      const { sources } = await this.sources();
      const source = sources.find(value => value.id === sourceId);
      if (!source) throw new LibraryError('Source not found.', 404);
      const directory = { agent: 'agents', skill: 'skills', instruction: 'instructions', prompt: 'prompts' }[kind];
      const base = path.basename(source.path) === directory ? source.path : path.join(source.path, directory);
      const relative = kind === 'skill' ? path.join(slug, 'SKILL.md') : `${slug}.${kind === 'instruction' ? 'instructions' : kind}.md`;
      const filename = path.join(base, relative);
      if (sources.some(value => value.readonly && contains(value.path, filename))) throw new LibraryError('Installed content is read-only.', 403);
      await this.safePath(filename, source);
      const content = `---\n${stringify({ name: slug, description })}---\n\n# ${slug.split('-').map(word => word[0].toUpperCase() + word.slice(1)).join(' ')}\n\n${kind === 'skill' ? '## Workflow\n\n' : ''}`;
      await fs.mkdir(path.dirname(filename), { recursive: true });
      await fs.writeFile(filename, content, { flag: 'wx' }).catch(error => {
        if (error.code === 'EEXIST') throw new LibraryError('An item with this filename already exists.', 409);
        throw error;
      });
      this.generation++;
      this.snapshot = null;
      return { id: identifier(normalized(filename)) };
    });
  }
}