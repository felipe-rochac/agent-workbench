# Public Release Checklist

## Local Gates

1. Run `npm ci` and `npx playwright install chromium`.
2. Run `npm run release:prepare`. This runs backend/script tests, a fresh build, browser tests, and source inspection, then exports an allowlisted source tree under `.release/source-*` with a SHA-256 manifest.
3. Run `npm audit --omit=dev`. Investigate advisories instead of blindly applying breaking upgrades.
4. Inspect the exported file list and content manually. Pattern-based checks cannot prove absence of all secrets or proprietary material.
5. Validate a clean exported checkout with `npm ci` and `npm run check`.

Only publish the inspected source export. Never upload this working directory wholesale. Exports omit `.local`, `.vscode`, logs, screenshots, reports, dependencies, compiled output, and connected project contents. Existing exports are not overwritten; delete old exports intentionally when no longer needed.

## Owner Decisions Before Publication

- Confirm permission to release the code and the MIT license/copyright holder. Employer or client approval cannot be inferred by tooling.
- Choose the GitHub owner, repository name, and visibility. Creating a remote, committing, and pushing require an explicit publishing request.
- Enable private vulnerability reporting, available secret scanning/push protection, and required CI checks. Restrict default-branch writes.
- Run the configured Windows/macOS/Linux and Node 22/24 matrix. Local Windows results do not establish other-platform support.
- Use synthetic screenshots from `npm run demo`; no production/company files, paths, or prompts.
- Keep the first release labeled preview until the matrix is green and limitations are understood. Do not claim an independent security review unless one actually occurred.

The repository is not yet associated with a public URL, so no fabricated badges, support addresses, or release links are provided. `private: true` prevents accidental npm publication and does not prevent a public GitHub repository.