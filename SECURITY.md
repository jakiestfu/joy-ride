# Security policy

## Report a vulnerability privately

Use [GitHub private vulnerability reporting](https://github.com/jakiestfu/joy-ride/security/advisories/new)
for a suspected security issue. If that option is unavailable, use a contact
option on the [maintainer's GitHub profile](https://github.com/jakiestfu) to request
a private reporting channel before sharing details.

Include the affected version or commit, a minimal reproduction, the expected
security boundary, and the potential impact. Describe any relevant browser,
hosting, or integration requirements. Redact credentials, tokens, personal data,
and unrelated information.

Please avoid public issues or pull requests containing exploit details while a
report is being reviewed. The maintainer can coordinate a fix and disclosure with
the reporter. Test only systems and data you own or have permission to use.

## Versions and scope

Security maintenance focuses on the latest published `@joy-ride/game` release
and the current `main` branch. Older versions may require an upgrade rather than
a backport.

Reports may concern the runtime, npm/CDN distribution, demo site, browser
extension, or desktop application. Ordinary gameplay effects on elements an
integrating page deliberately marks as interactive are expected behavior; a way
to escape those intended boundaries or expose private data should be reported.

For non-security bugs and feature requests, use
[GitHub issues](https://github.com/jakiestfu/joy-ride/issues).

## Dependency and workflow safeguards

Dependency installation waits 24 hours after a package is published. pnpm also
rejects a drop in publishing trust for releases from the last 90 days. These
settings live in `pnpm-workspace.yaml` and use public pnpm features.

Workflow checks run actionlint and zizmor on pushes and pull requests. Actions
use pinned commits, and checkouts do not persist credentials. Keep checks on
`pull_request`; do not run contributed code through `pull_request_target`.
