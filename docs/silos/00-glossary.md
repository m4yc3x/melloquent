# Silo: Glossary (00)

## 1. Purpose

Define every term used normatively across the silos. If a silo uses a word that is ambiguous in everyday English (e.g., "connection", "binding"), this file pins down what it means in melloquent.

## 2. Inputs & Outputs

This silo has no runtime surface. Its "output" is consistent terminology across all other silos.

## 3. Invariants

- INV-GLOSS-1: Every capitalised term used in another silo without further definition appears here.
- INV-GLOSS-2: Each term has exactly one definition.

## 4. Algorithm / Behavior

Not applicable.

### Terms

**Attribute.** A named value held by a Model instance. May be loaded from the database, set by user code, or computed by an accessor. Distinct from a "column" (which is the database concept).

**Binding.** A scalar value passed alongside SQL, substituted by the driver into a parameter placeholder (`?` or `$1`). Bindings are _never_ interpolated into SQL strings.

**Cast.** A declarative rule that converts an attribute between its database representation and its in-memory representation (e.g., `'json' ↔ object`, `'datetime' ↔ Date`).

**Connection.** A single live link to a database. Owns a transaction stack and can issue queries. Distinct from a _Driver_ (which manages connection acquisition for one database vendor) and a _Manager_ (which owns multiple connections by name).

**Dialect.** The variant of SQL produced by a Grammar for a specific database vendor: `sqlite`, `postgres`, `mysql`, `mssql`. Each dialect has its own identifier-quoting and parameter-placeholder rules.

**Driver.** An adapter that lets the core talk to one specific database client library. Implements `Driver` interface. Pairs with exactly one Grammar.

**Eager loading.** Pre-fetching related models in O(1) extra queries, regardless of result set size. Triggered by `.with(...)`. The opposite of _lazy loading_ (which fires one extra query per accessed parent — the N+1 problem).

**Eloquent Builder.** The query builder returned by `Model.query()`. Extends the base Query Builder with model-aware methods (eager loading, scopes, hydration). Same surface as the base builder for everything that doesn't touch models.

**Fillable.** The list of attribute names that may be assigned in bulk via `Model.create()` or `Model.fill()`. Anything not in `fillable` is silently dropped (or, in strict mode, throws). Mutually exclusive with `guarded`.

**Fixture.** A JSON file under `docs/fixtures/scenarios/` that pins a specific behaviour: input operations, expected SQL/bindings/result. Every fixture is language-agnostic.

**Grammar.** A pure (no I/O) component that compiles the Query Builder's AST into a SQL string + bindings, in one specific dialect. Pairs with exactly one Driver.

**Guarded.** The list of attribute names that may _not_ be assigned in bulk. Inverse of `fillable`. The special value `'*'` guards everything.

**Manager.** The Capsule equivalent. Owns named connections; resolves a Connection by name; provides `Manager.transaction()`.

**Migration.** A pair of `up`/`down` operations against the Schema Builder. Tracked in a `migrations` table by name + batch number.

**Model.** A class extending `Model` whose static fields describe the table mapping (`table`, `fillable`, `casts`, …). Each instance holds an attribute map. The active-record style: instances both _are_ a row and know how to _save_ themselves.

**Morph type / morph id.** The two-column convention used by polymorphic relationships. The type column stores either the related class name or a string alias from the _morph map_; the id column stores its primary key.

**Pivot.** A row in a many-to-many's intermediate table. May carry its own attributes (set with `withPivot`) and timestamps (set with `withTimestamps`). A _pivot model_ is a custom class for the pivot.

**Primary key.** The unique identifier column of a model. Defaults to `id`. Configurable via `static primaryKey`.

**Query Builder.** A fluent, immutable AST builder. No I/O. Compiled by a Grammar; executed by a Connection.

**Scope.** A reusable query constraint defined on a model. _Local_ scopes are static methods invoked explicitly; _global_ scopes apply automatically to every query for that model unless removed with `withoutGlobalScope`.

**Silo.** This kind of document. A self-contained spec of one module.

**Soft delete.** Logical deletion via a `deleted_at` timestamp instead of a `DELETE` statement. Models with `static softDeletes = true` filter `deleted_at IS NULL` from default queries.

**Timestamps.** The conventional pair `created_at` / `updated_at`. Auto-managed when `static timestamps = true`.

## 5. Edge Cases

None — terms are static.

## 6. Dependencies

None.

## 7. SQL Mapping

Not applicable.

## 8. Fixtures

None.

## 9. Conformance Checklist

None.

## 10. Port Notes

If a target language already overloads one of these words (e.g., Python's `connection` for the stdlib `sqlite3.Connection`), prefer melloquent's term in API names and the host language's term in implementation details. Cross-reference both in the port's docs.
