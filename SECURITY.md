# Security Policy

Thank you for taking the time to disclose a vulnerability responsibly.

## Supported versions

melloquent is in Phase 1 (pre-1.0). During this period only the latest
`0.x` minor release on `main` receives security fixes. Once 1.0 is cut, this
table will be updated to track LTS-style support windows.

| Version | Supported          |
| ------- | ------------------ |
| 0.x     | yes — latest minor |

## Reporting a vulnerability

**Please do not open a public GitHub issue for security reports.**

Instead, use one of the following private channels:

1. **GitHub Security Advisories** (preferred) — open a private advisory via
   the repository's _Security_ tab. This routes the report directly to the
   maintainers and lets us collaborate on a fix in a private fork.
2. **Email** — `hey@ori.wtf`. PGP key fingerprint will be published here
   once a 1.0 release is cut. Until then, plain email is acceptable;
   please mark the subject line `[security]`.

Include in your report:

- A description of the issue and the impact you believe it has.
- Steps to reproduce, ideally as a minimal failing test or runnable script.
- Affected version(s) / commit SHA.
- Any mitigations you are aware of.

## Response timeline

We aim for the following response targets, measured in business days:

| Stage                         | Target         |
| ----------------------------- | -------------- |
| Acknowledgement of report     | within 3 days  |
| Initial assessment + severity | within 7 days  |
| Fix or mitigation in `main`   | within 30 days |
| Coordinated public disclosure | within 90 days |

We will keep you informed throughout and credit you in the release notes
unless you prefer to remain anonymous.

## Scope

In scope:

- The `@melloquent/core` and `@melloquent/sqlite` packages.
- Any code in this repository, including the `examples/` and `scripts/`
  directories.

Out of scope (please report to the upstream project):

- Vulnerabilities in dependencies. If a dependency is affected and we are
  using it incorrectly, that is in scope.
- Vulnerabilities that require a malicious third-party package to already be
  installed in the host project's `node_modules`.
- Issues that require physical access to the developer's machine.

## Hall of fame

A list of researchers who have responsibly disclosed issues will be
published here once we have any to acknowledge.
