# Changelog

All notable changes to this project will be documented in this file. The
format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and
the project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Per-package changelogs are managed by [changesets](https://github.com/changesets/changesets);
this file aggregates the headline notes for the workspace as a whole.

## [Unreleased]

### Phase 1 — Foundation

The first public release. Establishes the architecture, the documentation
contract, and a usable read/write ORM against SQLite.

#### Added

- **`@melloquent/core`** — driver-agnostic ORM core.
  - `Manager` (the Capsule) and `Connection`, with lazy acquisition,
    savepoint-based nested transactions, and a synchronous `EventBus`.
  - `Driver` / `DriverConnection` interface (silo `19-driver-contract`).
  - Abstract `Grammar` base + identifier wrapping helpers.
  - Fluent, immutable `QueryBuilder` covering `select`, `from`, `distinct`,
    `selectRaw`, the `where` family (`where` / `orWhere` / `whereNot` /
    `whereIn` / `whereNotIn` / `whereNull` / `whereNotNull` / `whereBetween` /
    `whereColumn` / `whereExists` / `whereRaw` and the callback-form nested
    `where` via a `Proxy`-backed capture), `join` / `leftJoin` / `rightJoin` /
    `crossJoin` (positional and `JoinBuilder` callback forms), `groupBy`,
    `having`, `orderBy` / `orderByDesc` / `latest` / `oldest`, `limit` /
    `take` / `offset` / `skip` / `forPage`, `lockForUpdate` / `sharedLock`,
    `when`, raw expressions, aggregates (`count` / `sum` / `avg` / `min` /
    `max` / `exists` / `doesntExist`), `insert` / `insertGetId` / `update` /
    `delete` / `increment` / `decrement`, `pluck` / `value` / `first` /
    `firstOrFail` / `get` / `toSql`.
  - ActiveRecord `Model` with static-field configuration (`table`,
    `primaryKey`, `incrementing`, `timestamps`, `connectionName`, `fillable`,
    `guarded`, `casts`, `strictFill`); `fill` / `forceFill` / `getAttribute` /
    `setAttribute` / `getKey` / `toObject` / `toJSON`; `save` / `delete` /
    `fresh` / `refresh` / `replicate`; static `query` / `find` / `findOrFail` /
    `first` / `firstOrFail` / `all` / `create` / `hydrate` / `hydrateMany`.
  - Cast suite: `string`, `number`, `int`, `float`, `bigint`, `boolean`,
    `date`, `datetime`, `json`, `array`.
  - Dirty-attribute diffing (`Object.is` + value-equality for `Date` and
    `Uint8Array`) so `Model.save()` issues minimal UPDATEs.
  - `Builder<T>` (model-aware query builder) and `Collection<T>`.
  - Strict error hierarchy: `MelloquentError`, `ModelNotFoundError`,
    `RelationNotLoadedError`, `MassAssignmentError`, `GrammarUnsupportedError`,
    `ConnectionClosedError`, `BindingArityError`, `ConnectionNotConfiguredError`,
    `CastError`, `NoSuchAttributeError`.

- **`@melloquent/sqlite`** — SQLite driver and grammar built on Node 24's
  built-in `node:sqlite` (no native compile step).
  - `SqliteDriver`, `SqliteGrammar`, `sqlite()` factory, `SqliteOptions`.

- **Documentation** as a first-class deliverable.
  - Silo template + glossary (`docs/silos/{README, 00-glossary}.md`).
  - Normative silos: `01-connection`, `02-grammar`, `03-query-builder`,
    `06-model-attributes`, `19-driver-contract`.
  - Developer guide (`docs/guide/01-getting-started.md`).
  - Porting guide (`docs/porting/README.md`) explaining how to re-implement
    melloquent in another language using the silos and fixtures.
  - Architecture decision records: `0001-no-decorators`, `0002-node-sqlite`.
  - Five canonical JSON fixtures (`docs/fixtures/scenarios/qb/*.json`)
    pinning expected SQL across SQLite / Postgres / MySQL dialects.

- **Tooling and CI**.
  - pnpm workspaces + changesets (linked group), `engines.node ">=24.0.0"`.
  - Strict TypeScript (`strict` + `noUncheckedIndexedAccess` +
    `exactOptionalPropertyTypes` + more) with `rewriteRelativeImportExtensions`
    so source uses `.ts` and `tsc` rewrites to `.js` on emit.
  - ESLint flat config: `typescript-eslint/strict-type-checked` +
    `stylistic-type-checked` + `unicorn` + `import-x` + `n` + `promise`.
  - Prettier, lefthook pre-commit hooks, `.editorconfig`, conventional commits.
  - GitHub Actions matrix: typecheck / lint / format / docs:check, then test.
  - `scripts/docsCheck.ts` — validates silo templates and fixture shapes.
  - `packages/core/tests/conformance.ts` — runs JSON fixtures against the JS
    reference grammars.
  - `examples/blog-sqlite/` — runnable end-to-end demo.
  - 39/39 tests passing (32 unit + 7 integration).

### Known scope (deferred to later phases)

- Postgres / MySQL drivers (Phase 2)
- Schema builder + migration runner + CLI (Phase 2)
- Relationships — `hasOne`, `hasMany`, `belongsTo`, `belongsToMany`,
  `*Through`, polymorphic (Phases 2–3)
- Eager loading, scopes, soft deletes, events, observers (Phases 3–4)
- Pagination / chunking helpers, `firstOrCreate` / `updateOrCreate`,
  `replicate` enhancements (Phase 4)
- SQL Server driver, JSON path operators, full-text + spatial indexes (Phase 5)

[Unreleased]: https://github.com/m4yc3x/melloquent
