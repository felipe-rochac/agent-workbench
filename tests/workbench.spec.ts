import { test, expect } from '@playwright/test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import express from 'express';
import { Library } from '../server/library.mjs';
import { createApp } from '../server/app.mjs';

let root: string;
let address: string;
let server: Server;

test.beforeEach(async ({ page }) => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-ui-'));
  const project = path.join(root, 'checkout-service');
  const global = path.join(root, 'global', 'agents');
  await fs.mkdir(path.join(project, '.github', 'skills', 'testing-workflow'), { recursive: true });
  await fs.mkdir(path.join(project, '.github', 'agents'), { recursive: true });
  await fs.mkdir(global, { recursive: true });
  await fs.writeFile(path.join(global, 'reviewer.agent.md'), '---\nname: Code reviewer\ndescription: Review pull requests for correctness and maintainability.\nmodel: Test model\ntools: [read, search]\n---\n\n# Code review\n\nRead the diff and identify actionable issues.');
  await fs.writeFile(path.join(project, '.github', 'agents', 'architect.agent.md'), '---\nname: System architect\ndescription: Design clear boundaries and resilient services.\n---\n\n# Architecture\n\nExamine the current design first.');
  await fs.writeFile(path.join(project, '.github', 'skills', 'testing-workflow', 'SKILL.md'), '---\nname: testing-workflow\ndescription: Run focused unit tests and investigate failures.\n---\n\n# Test workflow\n\nRun tests.');
  const library = new Library({ cwd: project, home: root, dataDir: path.join(root, 'state'), globalSources: [{ name: 'Personal agents', path: global }], extensionRoots: [] });
  const app = createApp(library, { production: true });
  app.use(express.static(path.resolve('dist')));
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const info = server.address();
  address = `http://127.0.0.1:${typeof info === 'object' && info ? info.port : 0}`;
  await page.goto(address);
  await expect(page.getByRole('button', { name: 'Preview Code reviewer', exact: true })).toBeVisible();
});

test.afterEach(async () => {
  server.closeAllConnections();
  await new Promise<void>(resolve => server.close(() => resolve()));
  await fs.rm(root, { recursive: true, force: true });
});

test('theme follows the system and persists explicit choices', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('button', { name: 'System theme', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByRole('button', { name: 'Dark theme', exact: true }).click();
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(24, 25, 27)');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Dark theme', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: 'Light theme', exact: true }).click();
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByRole('button', { name: 'System theme', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('dark theme covers desktop and mobile previews, editor, and dialogs', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole('button', { name: 'Dark theme', exact: true }).click();
  await expect(page.locator('.resource-card').first()).toHaveCSS('background-color', 'rgb(34, 36, 38)');
  await page.screenshot({ path: 'test-results/dark-desktop.png', animations: 'disabled' });
  await page.getByRole('button', { name: 'Preview Code reviewer', exact: true }).click();
  await expect(page.locator('.inspector')).toHaveCSS('background-color', 'rgb(34, 36, 38)');
  await page.getByRole('button', { name: 'Edit file', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Edit resource source' })).toHaveCSS('background-color', 'rgb(28, 30, 32)');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'test-results/dark-editor-mobile.png', animations: 'disabled' });
  await page.locator('.inspector').getByRole('button', { name: 'Close preview', exact: true }).click();
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.locator('.topbar').scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expect(page.getByRole('button', { name: 'Light theme', exact: true })).toBeInViewport();
    await expect(page.getByRole('button', { name: 'System theme', exact: true })).toBeInViewport();
  }
  await page.getByRole('button', { name: 'New resource', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCSS('background-color', 'rgb(34, 36, 38)');
  await expect(page.getByRole('dialog').getByLabel('Name', { exact: true })).toHaveCSS('background-color', 'rgb(28, 30, 32)');
  await page.screenshot({ path: 'test-results/dark-dialog-mobile.png', animations: 'disabled' });
});

test('searches real content, pins, filters, and previews at desktop size', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await expect(page.locator('.resource-card')).toHaveCount(3);
  await page.screenshot({ path: 'test-results/library-desktop.png', fullPage: true, animations: 'disabled' });
  await page.getByRole('textbox', { name: 'Search resources' }).fill('actionable issues');
  await expect(page.locator('.resource-card')).toHaveCount(1);
  await page.getByRole('button', { name: 'Clear search', exact: true }).click();
  await page.getByRole('button', { name: 'Pin Code reviewer', exact: true }).click();
  await page.getByRole('tab', { name: 'Pinned', exact: true }).click();
  await expect(page.locator('.resource-card')).toHaveCount(1);
  await page.getByRole('button', { name: 'Preview Code reviewer', exact: true }).click();
  const inspector = page.getByRole('complementary', { name: 'Resource preview' });
  await expect(inspector.getByRole('heading', { name: 'Code reviewer', exact: true })).toBeVisible();
  await expect(inspector.getByText('Test model', { exact: true })).toBeVisible();
  await inspector.getByRole('tab', { name: 'Source', exact: true }).click();
  await expect(inspector.locator('pre')).toContainText('name: Code reviewer');
  await page.screenshot({ path: 'test-results/preview-desktop.png', fullPage: true, animations: 'disabled' });
  await page.getByRole('button', { name: 'Close preview', exact: true }).click();
  await page.getByRole('tab', { name: /All resources/ }).click();
  await page.getByRole('combobox', { name: 'Filter by scope' }).selectOption('project');
  await expect(page.locator('.resource-card')).toHaveCount(2);
  await page.getByRole('button', { name: 'List view', exact: true }).click();
  await expect(page.locator('.resource-list')).toBeVisible();
  expect(errors).toEqual([]);
});

test('creates, edits, archives and restores a skill through the UI', async ({ page }) => {
  await page.getByRole('button', { name: 'New resource', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Resource type').selectOption('skill');
  await dialog.getByLabel('Name', { exact: true }).fill('new-workflow');
  await dialog.getByLabel('Description', { exact: true }).fill('Use when validating the browser workflow.');
  await dialog.getByRole('button', { name: 'Create skill', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  const editor = page.getByRole('textbox', { name: 'Edit resource source' });
  await expect(editor).toBeVisible();
  await editor.fill(`${await editor.inputValue()}Browser-tested content.\n`);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(editor).not.toBeVisible();
  const filename = path.join(root, 'checkout-service', '.github', 'skills', 'new-workflow', 'SKILL.md');
  expect(await fs.readFile(filename, 'utf8')).toContain('Browser-tested content.');
  await page.getByRole('button', { name: 'Archive file', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Archive resource', exact: true }).click();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await page.getByRole('tab', { name: 'Archived', exact: true }).click();
  await page.getByRole('button', { name: 'Preview new-workflow', exact: true }).click();
  await page.getByRole('button', { name: 'Restore file', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Restore resource', exact: true }).click();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  expect(await fs.readFile(filename, 'utf8')).toContain('Browser-tested content.');
});

test('connects a second project and disconnects without deleting it', async ({ page }) => {
  const folder = path.join(root, 'second-project');
  await fs.mkdir(path.join(folder, '.github', 'agents'), { recursive: true });
  await fs.writeFile(path.join(folder, '.github', 'agents', 'helper.agent.md'), '---\nname: Project helper\ndescription: A second project resource\n---\n\nHelp.');
  await page.getByRole('button', { name: 'Manage sources', exact: true }).click();
  await page.getByRole('main').getByRole('button', { name: 'Connect project', exact: true }).click();
  await page.getByRole('dialog').getByLabel('Project folder').fill(folder);
  await page.getByRole('dialog').getByRole('button', { name: 'Connect folder', exact: true }).click();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await expect(page.getByRole('heading', { name: 'second-project', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Preview Project helper', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Manage sources', exact: true }).click();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Disconnect second-project', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Disconnect second-project', exact: true })).not.toBeVisible();
  expect((await fs.stat(folder)).isDirectory()).toBe(true);
});

test('keeps unsaved edits on conflict and blocks accidental navigation', async ({ page }) => {
  await page.getByRole('button', { name: 'Preview Code reviewer', exact: true }).click();
  await page.getByRole('button', { name: 'Edit file', exact: true }).click();
  const editor = page.getByRole('textbox', { name: 'Edit resource source' });
  await editor.fill(`${await editor.inputValue()}\nMy unsaved work.`);
  page.once('dialog', dialog => dialog.dismiss());
  await page.getByRole('button', { name: 'Close preview', exact: true }).click();
  await expect(editor).toContainText('My unsaved work.');
  page.once('dialog', dialog => dialog.dismiss());
  await page.getByRole('button', { name: 'New resource', exact: true }).click();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await expect(editor).toContainText('My unsaved work.');
  await fs.appendFile(path.join(root, 'global', 'agents', 'reviewer.agent.md'), '\nChanged externally.');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('changed on disk');
  await expect(editor).toContainText('My unsaved work.');
});

test('project and folder filters distinguish same-named nested resources', async ({ page }) => {
  const nested = path.join(root, 'checkout-service', 'src', 'ehr', '.github', 'skills', 'review');
  const other = path.join(root, 'another-project');
  await fs.mkdir(nested, { recursive: true });
  await fs.mkdir(path.join(other, '.github', 'skills', 'review'), { recursive: true });
  const content = '---\nname: shared-review\ndescription: Review this project\n---\n';
  await fs.writeFile(path.join(nested, 'SKILL.md'), content);
  await fs.writeFile(path.join(other, '.github', 'skills', 'review', 'SKILL.md'), content);
  const response = await page.request.post(`${address}/api/projects`, { headers: { 'x-agent-workbench': 'local' }, data: { path: other } });
  expect(response.ok()).toBe(true);
  await page.getByRole('button', { name: 'Refresh from disk', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Preview shared-review', exact: true })).toHaveCount(2);
  await page.getByRole('combobox', { name: 'Filter by project', exact: true }).selectOption({ label: 'checkout-service (3)' });
  await expect(page.getByRole('heading', { name: 'checkout-service', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Preview shared-review', exact: true })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Preview Code reviewer', exact: true })).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Filter by project folder', exact: true }).selectOption('src/ehr/.github/skills/review');
  await expect(page.locator('.resource-card')).toHaveCount(1);
  await expect(page.locator('.project-resource-path')).toHaveText('src/ehr/.github/skills/review/SKILL.md');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/project-mobile.png', animations: 'disabled' });
  await page.getByRole('combobox', { name: 'Filter by project', exact: true }).selectOption({ label: 'another-project (1)' });
  await expect(page.getByRole('combobox', { name: 'Filter by project folder', exact: true })).toHaveValue('');
  await expect(page.locator('.project-resource-path')).toHaveText('.github/skills/review/SKILL.md');
});

test('exact-copy inspection and worktree filters are non-destructive', async ({ page }) => {
  const project = path.join(root, 'checkout-service');
  const worktree = path.join(root, 'feature-checkout');
  const gitDir = path.join(project, '.git', 'worktrees', 'feature');
  await fs.mkdir(gitDir, { recursive: true });
  await fs.mkdir(worktree);
  await fs.writeFile(path.join(gitDir, 'commondir'), '../..');
  await fs.writeFile(path.join(worktree, '.git'), `gitdir: ${gitDir}`);
  await fs.writeFile(path.join(worktree, 'AGENTS.md'), '# Shared project guidance');
  await fs.writeFile(path.join(project, 'AGENTS.md'), '# Shared project guidance');
  const response = await page.request.post(`${address}/api/projects`, { headers: { 'x-agent-workbench': 'local' }, data: { path: worktree } });
  expect(response.ok()).toBe(true);
  await page.getByRole('button', { name: 'Refresh from disk', exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Projects' }).getByText('Worktree', { exact: true })).toBeVisible();
  await page.getByRole('checkbox', { name: 'Exact copies only' }).check();
  await expect(page.locator('.resource-card')).toHaveCount(2);
  await expect(page.locator('.resource-flags').getByText('2 exact copies')).toHaveCount(2);
  await page.getByRole('checkbox', { name: 'Include worktrees' }).uncheck();
  await expect(page.locator('.resource-card')).toHaveCount(1);
  await page.getByRole('button', { name: 'Preview AGENTS', exact: true }).click();
  const copies = page.getByRole('region', { name: 'Exact copies' });
  await expect(copies).toContainText('feature-checkout');
  await copies.getByRole('button').click();
  await expect(page.locator('.inspector .scope-chip')).toContainText('feature-checkout');
  expect(await fs.readFile(path.join(worktree, 'AGENTS.md'), 'utf8')).toBe('# Shared project guidance');
});

test('mobile navigation and preview fit without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('heading', { name: 'Your agent library' })).toBeVisible();
  await page.screenshot({ path: 'test-results/library-mobile.png', fullPage: true, animations: 'disabled' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Open navigation', exact: true }).click();
  await page.getByRole('navigation', { name: 'Library', exact: true }).getByRole('button', { name: /^Skills/ }).click();
  await expect(page.locator('.resource-card')).toHaveCount(1);
  await page.getByRole('button', { name: 'Preview testing-workflow', exact: true }).click();
  await expect(page.getByRole('complementary', { name: 'Resource preview' })).toBeVisible();
  await page.screenshot({ path: 'test-results/preview-mobile.png', fullPage: true, animations: 'disabled' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('complementary', { name: 'Resource preview' }).getByRole('button', { name: 'Close preview', exact: true }).click();
});