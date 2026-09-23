import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inspectText, files, folders } from './release.mjs';

test('release checks detect synthetic credentials and machine paths without logging their values', () => {
  assert.ok(inspectText('gh' + 'p_' + 'x'.repeat(36)).includes('GitHub token'));
  assert.ok(inspectText(['-----BEGIN', 'PRIVATE KEY-----'].join(' ')).includes('private key'));
  assert.ok(inspectText(['C:', 'Users', 'synthetic', 'private'].join('/')).includes('machine-local path'));
  assert.deepEqual(inspectText('const project = process.cwd();'), []);
});

test('release allowlist excludes state, captured media, build output, and editor configuration', () => {
  for (const privateFolder of ['.local', '.vscode', 'test-results', 'dist', 'node_modules', '.release']) {
    assert.equal(folders.includes(privateFolder), false);
    assert.equal(files.includes(privateFolder), false);
  }
});