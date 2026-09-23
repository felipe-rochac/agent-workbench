# Agent Workbench

A local dashboard for GitHub Copilot agents, skills, instructions, and prompts across projects and user-level folders. Uses real Markdown files, not a hosted account or a mock catalog.

**0.1.0 preview.** Independent, community software; not affiliated with GitHub or Microsoft. This is a local application, not a GitHub Pages site or a remotely hosted service. See [SECURITY.md](SECURITY.md) for the trust model and [docs/RELEASING.md](docs/RELEASING.md) for publication gates.

## Run

Requires Node.js 22.12 or newer and npm.

```sh
npm ci
npm run dev
```

Open the URL printed in the terminal, normally **http://127.0.0.1:4317**. The server selects another port if that port is occupied. It binds only to `127.0.0.1`; do not expose it through a public reverse proxy.

For a production build:

```sh
npm run build
npm start
```

## Library

- Search names, descriptions, file paths, and contents; filter by resource type, scope, project, or archive status.
- Light, dark, and system appearance with a browser-local preference.
- Inspect exact-content copies, follow their locations, and include/exclude linked worktrees. Matching content does not mean a resource is unused; nothing is deleted automatically.
- Preview rendered Markdown and YAML metadata, inspect source, pin resources, copy/download content, or open the original file in VS Code.
- Connect projects using their absolute folder paths. Connections persist across restarts; disconnecting never deletes project files.
- Select a project in the sidebar or Project filter, then narrow to a folder within its hierarchy. Cards show project ownership and repository-relative paths, including for identically named resources. Separately connected child projects own their resources without duplicating them under a parent.
- Create and edit resources in user/project locations. Global and project scope remain explicit.
- Archive files by adding `.archived` to their filename and restore them from the Archived tab. This is not a Copilot enable/disable setting.
- Add nonstandard source folders under **Manage sources**. They have a separate Custom scope and can be disconnected. Do not connect an entire parent of unrelated repositories as a global source.
- Refresh explicitly to pick up changes made outside Workbench. There is no filesystem watcher.

## Discovery

Default user locations include the `agents`, `skills`, `instructions`, and `prompts` subfolders of `~/.copilot`, `~/.agents`, and `~/.claude`, plus VS Code user/profile prompt folders. Enabled absolute locations in VS Code's `chat.agentFilesLocations`, `chat.agentSkillsLocations`, `chat.instructionsFilesLocations`, and `chat.promptFilesLocations` settings are also scanned.

Connected projects are scanned recursively for recognized resources, including nested `.github`, `.agents`, and `.claude` folders, skill folders, and `AGENTS.md` files at any level. Enabled custom locations in each project's root `.vscode/settings.json` are included. Resource filenames are `*.agent.md`, `SKILL.md`, `*.instructions.md`, `*.prompt.md`, `copilot-instructions.md`, and `AGENTS.md`. Plain `.md` files directly inside an `agents` folder are also recognized. Dependency, build-output, Workbench state, and worktree folders (including `.ado-pr-worktrees`) are excluded.

Nested Git repository boundaries are skipped unless separately connected as projects. Linked worktrees can be connected explicitly and are labeled Worktree. Unversioned folders lack a reliable repository boundary; choose source roots narrowly. Global is reserved for known user-level locations and user-configured VS Code locations, not arbitrary added folders.

Extension resources in common directories and manifest-contributed locations are read-only. Copilot installed plugins are read-only too. On Windows, bundled resources are detected from the active VS Code installation when its environment is available; otherwise the most recently updated version is used. Stale version folders are not combined into the library.

Discovery is a file inventory, not a claim that Copilot currently enables every listed resource. Arbitrary repository folders, remote GitHub organization agents, remote/WSL environments, VS Code multi-root `.code-workspace` settings, and unusual extension locations are not automatically enumerated. Connect each project or add a source folder explicitly. Linked directories are skipped with a notice; scan depth is limited to 14 and files to 1 MB.

## File Safety And Privacy

- File writes are restricted to discovered sources; extension/plugin content is read-only.
- Saves validate YAML frontmatter and compare a content hash to reject stale changes. The previous file is backed up under `.local/backups/<file-id>/` before replacement; copy a backup over the original to recover it.
- Saves use a temporary file and rename to avoid partially written content. Hash checking reduces conflicts but is not an inter-process filesystem lock; avoid simultaneous writes from multiple editors.
- Saves reuse the last inventory for lookup, recheck source registration and the selected file, and invalidate the inventory afterward. Refresh still performs a full scan; concurrent scans share one in-flight operation.
- Archives never overwrite an existing archive or restore destination.
- Symlink/junction writes and path-traversal names are rejected. Unsupported or unreadable paths produce discovery notices.
- The API checks the host, origin, and an app-specific request header. There is no remote login or cloud service. Other trusted local processes can access the local API.
- Fonts and app assets are served locally. Markdown HTML is not executed and embedded Markdown images are not fetched automatically. Following a link or opening VS Code remains an explicit action.
- Project/source registrations live in `.local/projects.json`; pins are browser-local. `.local` and generated outputs are ignored by Git. Backups are not automatically pruned.

`PORT`, `WORKBENCH_PROJECT`, and `WORKBENCH_DATA_DIR` can override the initial port, default project, and local state directory.

## Checks

```sh
npm test
npm run build
npx playwright install chromium
npm run test:ui
npm run release:check
```

Backend tests cover discovery, stale saves, backups, YAML validation, read-only sources, traversal protection, archives, source/project registration, active VS Code selection, and directory links. Browser tests cover navigation, search, pinning, preview, creation/editing, archive/restore, project connections, conflicts, unsaved changes, and mobile layout. All test writes use temporary directories, never your real agents or skills.

## Demo And Distribution

After building, `npm run demo` starts an isolated synthetic library on a free port. Use it for screenshots and demonstrations instead of your connected repositories. It does not discover your real user folders or extensions; connecting additional paths remains an explicit action.

`npm run release:prepare` runs the local gates and exports a scanned, allowlisted source tree under `.release`. It does not initialize Git, commit, upload, or publish anything. The source export excludes local configuration, backups, real resources, screenshots, and dependencies. Inspect the manifest and obtain any necessary ownership approval before publication.

CI is configured for Windows, macOS, and Linux with Node 22/24. Those platforms are release targets, not claims that remote CI has already run. MIT licensed; see [LICENSE](LICENSE), [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md), and [CONTRIBUTING.md](CONTRIBUTING.md).