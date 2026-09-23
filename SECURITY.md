# Security

Agent Workbench is a local filesystem editor, not a hosted or multi-user service. Never expose its port to a LAN, public proxy, tunnel, or GitHub Pages. Only connect folders you trust. Keep it stopped when not in use.

## Reporting

Do not post credentials, private configuration, customer data, or exploitable details in a public issue. Use the repository's GitHub **Security > Report a vulnerability** flow once its owner enables private vulnerability reporting. If unavailable, open a minimal issue requesting a private reporting channel without disclosing the vulnerability. There is no promised response SLA for this preview.

## Protections And Limits

- Loopback binding, host/origin checks, and a custom API header block ordinary cross-site browser requests; the header is not authentication against local processes.
- Production uses a restrictive Content Security Policy; Markdown HTML is not executed and remote images are not fetched automatically.
- Installed content is read-only. Writes reject path traversal and symbolic links, validate YAML, and check the file's current hash. Saves retain a previous-content backup.
- Backups and project registrations can contain sensitive data. They stay in `.local` and must not be published. Backups have no retention limit; remove them intentionally according to your organization's policy.
- Hash checks are not inter-process locks. A malicious local process can race filesystem checks. Do not edit untrusted shared directories or run concurrent editors against the same file.
- Git worktree detection uses filesystem metadata only. Discovery never runs repository scripts or Git hooks.
- Only the current preview is maintained. Dependency audits and tests are not an independent security audit.

Release owners must enable private vulnerability reporting, secret scanning, push protection where available, and protected-branch checks before advertising a public release.