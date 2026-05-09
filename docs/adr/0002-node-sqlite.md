# ADR 0002: Use `node:sqlite` (built-in) for the SQLite driver

**Status:** accepted (2026-05-08)

## Context

`@melloquent/sqlite` needs a SQLite client. Two real options:

1. **`better-sqlite3`** — the de-facto Node SQLite library. Synchronous, fast,
   but ships C++ code via node-gyp. Requires a working compile toolchain on
   the user's machine (Visual Studio Build Tools on Windows, Xcode on macOS,
   `build-essential` on Linux). Build failures are common; native modules
   also have to be rebuilt per Node ABI.

2. **`node:sqlite`** — a built-in module added in Node 22 (experimental) and
   stabilising through Node 24. Same synchronous shape as `better-sqlite3`.
   Zero install footprint, zero compile step, ships with the runtime.

melloquent already requires Node 24 (`engines.node": ">=24.0.0"`). The
zero-build dev story (ADR 0001) leans on Node 24's `--experimental-strip-types`.

## Decision

Use `node:sqlite`. Drop the `better-sqlite3` dependency entirely.

## Consequences

- **+** No native compile step. `pnpm install` does not require Visual
  Studio / Xcode / `build-essential`.
- **+** No ABI rebuilds across Node minor versions.
- **+** Driver package install is sub-second; the full `@melloquent/sqlite`
  download is text-only.
- **+** Matches the project's "Node 24 native" disposition.
- **−** `node:sqlite` is currently behind an `--experimental` warning at
  runtime. Consumers who care about clean stderr can pass `--no-warnings`.
- **−** API shape differs slightly from `better-sqlite3` (e.g.,
  `result.changes` is a `bigint` rather than `number`; we coerce in the
  driver).
- **−** When the experimental warning is finally lifted (post-Node 24.x),
  the driver should drop the implicit acceptance comment.

## Alternatives considered

- Ship both: too much surface to support for marginal value.
- Stay on `better-sqlite3`: rejected for the install ergonomics.
