import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const files = ['.gitignore', 'package.json', 'package-lock.json', 'index.html', 'tsconfig.json', 'vite.config.ts', 'playwright.config.ts', 'README.md', 'LICENSE', 'SECURITY.md', 'CONTRIBUTING.md', 'CHANGELOG.md', 'THIRD_PARTY_NOTICES.md'];
export const folders = ['src', 'server', 'public', 'tests', 'scripts', 'docs', '.github'];
const allowedExtensions = new Set(['.ts', '.tsx', '.mjs', '.css', '.md', '.svg', '.yml', '.yaml', '.json']);
const blockedParts = new Set(['.git', '.local', '.vscode', 'node_modules', 'dist', 'test-results', 'playwright-report']);

export function inspectText(content, home = os.homedir()) {
  const findings = [];
  const rules = [
    ['private key', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
    ['GitHub token', /(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/],
    ['cloud access key', /(?:AKIA|ASIA)[A-Z0-9]{16}/],
    ['credential assignment', /(?:password|api[_-]?key|client[_-]?secret)\s*[:=]\s*["'][^"'\s]{12,}["']/i],
    ['machine-local path', /(?:[A-Z]:[\\/]LocalOnly[\\/]|[A-Z]:[\\/]Users[\\/][^\s/\\]+|\/Users\/[^\s/]+|\/home\/[^\s/]+)/i],
    ['internal work item URL', /https?:\/\/(?:[^/]+\.visualstudio\.com|dev\.azure\.com)\//i],
  ];
  for (const [label, expression] of rules) if (expression.test(content)) findings.push(label);
  if (home.length > 5 && [home, home.replaceAll('\\', '/'), home.replaceAll('\\', '\\\\')].some(value => content.toLowerCase().includes(value.toLowerCase()))) findings.push('current user home path');
  return findings;
}

export async function inspectRelease(root) {
  const entries = [];
  const failures = [];
  const visit = async relative => {
    const filename = path.join(root, relative);
    const stat = await fs.lstat(filename);
    if (stat.isSymbolicLink()) throw new Error(`Release symlink rejected: ${relative}`);
    if (relative.split('/').some(part => blockedParts.has(part) || part.startsWith('.env'))) throw new Error(`Private path rejected: ${relative}`);
    if (stat.isDirectory()) {
      for (const entry of (await fs.readdir(filename)).sort()) await visit(`${relative}/${entry}`);
      return;
    }
    if (!files.includes(relative) && !allowedExtensions.has(path.extname(relative))) throw new Error(`Unexpected release file: ${relative}`);
    if (stat.size > 2 * 1024 * 1024) throw new Error(`Oversized source file: ${relative}`);
    const content = await fs.readFile(filename);
    const problems = inspectText(content.toString('utf8'));
    for (const problem of problems) failures.push(`${relative}: ${problem}`);
    entries.push({ path: relative, sha256: crypto.createHash('sha256').update(content).digest('hex'), bytes: content.length });
  };
  for (const relative of [...files, ...folders]) await visit(relative);
  if (failures.length) throw new Error(`Release inspection failed (values redacted):\n${failures.join('\n')}`);
  return entries;
}

async function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const entries = await inspectRelease(root);
  console.log(`Release inspection passed: ${entries.length} allowlisted source files. No matching secret or local-path patterns.`);
  if (process.argv.includes('--export')) {
    const parent = path.join(root, '.release');
    await fs.mkdir(parent, { recursive: true });
    const destination = await fs.mkdtemp(path.join(parent, 'source-'));
    for (const entry of entries) {
      const target = path.join(destination, entry.path);
      await fs.mkdir(path.dirname(target), { recursive: true });
      const content = await fs.readFile(path.join(root, entry.path));
      if (crypto.createHash('sha256').update(content).digest('hex') !== entry.sha256) throw new Error(`Source changed during export: ${entry.path}`);
      await fs.writeFile(target, content, { flag: 'wx' });
    }
    await fs.writeFile(path.join(destination, 'RELEASE-MANIFEST.json'), JSON.stringify(entries, null, 2));
    console.log(`Sanitized source export: ${path.relative(root, destination)}`);
    console.log('Not uploaded. Review ownership, license, manifest, and CI before publishing.');
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();