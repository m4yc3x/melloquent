# Contributing to melloquent

Thanks for taking the time. This is a young project and contributions are
welcome — bug reports, doc fixes, and pull requests alike. Please read the
following so we don't waste each other's time.

## Code of conduct

This project follows the [Contributor Covenant](./CODE_OF_CONDUCT.md). By
participating you agree to abide by it.

## Project shape (in 60 seconds)

melloquent is a pnpm + changesets monorepo of related packages:

| Path              | What it is                                            |
| ----------------- | ----------------------------------------------------- |
| `packages/core`   | The driver-agnostic ORM core.                         |
| `packages/sqlite` | SQLite driver + grammar (built on `node:sqlite`).     |
| `docs/silos/`     | The **normative** specification, one file per module. |
| `docs/fixtures/`  | Language-agnostic JSON test scenarios.                |
| `docs/guide/`     | Task-oriented developer docs.                         |
| `docs/porting/`   | How to port melloquent to another language.           |
| `docs/adr/`       | Architecture decision records.                        |
| `examples/`       | Runnable demos.                                       |

The full plan is on the project README. Phase 1 is the current scope;
Postgres, MySQL, migrations, and relationships land in later phases.

## Getting started

Requirements:

- **Node 24** or newer (`.nvmrc` pins 24)
- **pnpm 9** or newer

```bash
git clone https://github.com/m4yc3x/melloquent.git
cd melloquent
pnpm install
pnpm typecheck     # tsc --build across the workspace
pnpm lint          # eslint flat config, strict-type-checked
pnpm format:check  # prettier
pnpm test          # node:test
pnpm docs:check    # silo + fixture validator
```

Running the example end-to-end:

```bash
pnpm --filter blog-sqlite-example start
```

## Workflow

1. **Open an issue first** for anything bigger than a typo. We'd rather
   discuss the design than reject a finished PR.
2. **Branch from `main`** (`feat/<short-description>`, `fix/<short-description>`,
   `docs/<short-description>`).
3. **Make your change.** New public exports require a corresponding silo
   entry — `docs:check` enforces this in CI.
4. **Run the local checks**:

   ```bash
   pnpm typecheck && pnpm lint && pnpm format:check && pnpm test && pnpm docs:check
   ```

5. **Add a changeset** describing the user-visible change:

   ```bash
   pnpm changeset
   ```

   Pick `patch` for fixes, `minor` for additive features, `major` only for
   breaking changes. Phase 1 packages are in a linked group so they version
   together.

6. **Commit and push.** Commit messages follow [Conventional
   Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`,
   `test:`, `refactor:`, `chore:`). The pre-commit hook runs typecheck +
   lint + format on staged files.

7. **Open a pull request** against `main`. Fill out the PR template; CI must
   be green to merge.

## What "good" looks like

### TypeScript

- No `any`, no `as any`, no `// @ts-ignore`. Use `// @ts-expect-error` with
  a one-line justification when the type system genuinely can't help.
- Public APIs must have explicit return types and JSDoc.
- Prefer `readonly` everywhere data isn't intentionally mutable.
- The full strict + `noUncheckedIndexedAccess` + `exactOptionalPropertyTypes`
  bar applies — the lint config doesn't relax it.

### Tests

- Unit tests live under `packages/<pkg>/tests/unit/`, integration tests under
  `tests/integration/`.
- Use `node:test` and `node:assert/strict`. We don't use Jest or Vitest.
- New behaviour ships with at least one test. Bug fixes ship with the
  failing test that proves the fix.
- For SQL-emitting code, also add a fixture under
  `docs/fixtures/scenarios/<silo>/` and reference it from the appropriate
  silo's section 9 (Conformance Checklist).

### Documentation

- Every new public export must be referenced from a silo. `docs:check` checks
  that silo files have all 10 templated sections (see
  `docs/silos/README.md`).
- New behaviour is described in the appropriate silo's section 4
  (Algorithm) and section 5 (Edge Cases), not just in code comments.
- Architectural choices ship as an ADR under `docs/adr/`.

### Lint

`pnpm lint` is the source of truth. If a rule fires, prefer fixing the code
to disabling the rule; when a disable is justified, scope it to one line and
add a comment explaining why.

## What we don't merge

- Code without tests.
- Public-API changes without a silo entry and a changeset.
- Style-only PRs that thrash large blocks (Prettier already runs in CI).
- New runtime dependencies in `@melloquent/core` (the core has zero deps and
  intends to keep it that way).
- Breaking changes without an ADR.

## Reporting security issues

Please do not file a public issue for a security vulnerability. See
[`SECURITY.md`](./SECURITY.md) for the disclosure process.

## License

By contributing, you agree that your contributions are licensed under the
project's [MIT license](./LICENSE).
