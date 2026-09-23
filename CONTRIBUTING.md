# Contributing

Use Node.js 22.12+ (CI covers Node 22 and 24). Install with `npm ci`, then `npx playwright install chromium` and `npm run check`.

- Keep filesystem operations in `server/library.mjs`; use temporary fixtures for every write test.
- Never add real agents, skills, company project names, screenshots, local state, or credentials to fixtures or issues.
- Keep scope, project ownership, read-only protections, and conflict detection intact.
- Check both themes and mobile layouts for UI changes. Run `npm run build` before browser tests: they serve `dist`.
- Do not add automatic cleanup/deletion based on duplicate content. Exact copies do not prove resources are unused.
- Review `SECURITY.md` before changing file access or HTTP behavior.
- Submit focused pull requests with tests and a brief description. Contributions must be yours to publish and are provided under the repository's MIT license.

For screenshots, use `npm run demo` after building. It starts with temporary, synthetic data and no real global sources.