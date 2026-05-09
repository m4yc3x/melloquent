# Silo: Driver Contract (19)

## 1. Purpose

Define the contract every database driver must implement. The core (Connection, QueryBuilder, Migrator, Eloquent) talks to databases exclusively through this interface. Any driver that satisfies it — first-party (`@melloquent/sqlite`, `@melloquent/postgres`, `@melloquent/mysql`) or third-party — plugs into the rest of the system without further coordination.

This silo is **normative** and **lower-bound**: it must be written and reviewed _before_ any code in the surrounding silos.

## 2. Inputs & Outputs

The driver is a value object satisfying:

```ts
interface Driver {
  readonly dialect: 'sqlite' | 'postgres' | 'mysql' | 'mssql';
  readonly grammar: Grammar; // bound 1:1 to this driver

  connect(config: DriverConfig): Promise<DriverConnection>;
}

interface DriverConnection {
  /** Run a query expected to return rows. Bindings are positional. */
  select<R = Row>(sql: string, bindings: ReadonlyArray<Binding>): Promise<R[]>;

  /** Run an INSERT and return either the new auto-increment id (if requested
   *  via `returning`) or undefined. Last-inserted id is dialect-specific. */
  insert(
    sql: string,
    bindings: ReadonlyArray<Binding>,
    returning?: 'id',
  ): Promise<number | bigint | undefined>;

  /** Run an UPDATE/DELETE; return the affected row count. */
  affecting(sql: string, bindings: ReadonlyArray<Binding>): Promise<number>;

  /** Run a statement with no result and no row count (DDL, PRAGMA). */
  statement(sql: string, bindings: ReadonlyArray<Binding>): Promise<void>;

  /** Begin a transaction at the given savepoint depth (0 = outermost). */
  beginTransaction(savepointName: string | null): Promise<void>;
  commit(savepointName: string | null): Promise<void>;
  rollback(savepointName: string | null): Promise<void>;

  /** Release the underlying handle back to its pool. Idempotent. */
  release(): Promise<void>;
}

type Binding = string | number | bigint | boolean | Date | Uint8Array | null;
type Row = Record<string, Binding>;
```

The driver **does not** know about Models, the Eloquent Builder, eager loading, or relationships. Those layers compile down to `(sql, bindings)` and call one of the four execution methods above.

## 3. Invariants

- **INV-DRV-1:** Bindings are passed as a discrete array. SQL strings never contain interpolated user values.
- **INV-DRV-2:** A `DriverConnection` belongs to **exactly one** logical Connection at a time. Concurrent use is undefined behaviour.
- **INV-DRV-3:** `release()` is idempotent. Calling it twice is not an error.
- **INV-DRV-4:** Transaction methods accept a `savepointName`. When `null`, the operation targets the outermost transaction; when a string, it targets a SAVEPOINT of that name. The driver is responsible for emitting `SAVEPOINT name` / `RELEASE SAVEPOINT name` / `ROLLBACK TO name` when the name is non-null.
- **INV-DRV-5:** `select` always returns an `Array<Row>` (possibly empty) on success. It never returns `null` or `undefined`.
- **INV-DRV-6:** `insert` with `returning: 'id'` returns the row's auto-increment primary key when the table has one, otherwise `undefined`. Never throws solely because the table lacks one.
- **INV-DRV-7:** A driver pairs with exactly one Grammar. The pairing is exposed via `Driver.grammar`. Mixing a driver with a foreign grammar is undefined behaviour.
- **INV-DRV-8:** All four execution methods accept the same `Binding` union. Drivers that need richer types (e.g., `pg`'s arrays) accept those types via _explicit_ coercion in the Grammar, not by extending `Binding`.
- **INV-DRV-9:** `select` rows have **column names** as keys, exactly as written by the SELECT clause. No quoting, no aliasing, no case folding beyond what the database itself does.
- **INV-DRV-10:** A driver does not log, retry, or instrument. Those concerns belong to the Connection layer.

## 4. Algorithm / Behavior

### `connect(config)`

1. Validate `config` against the driver's dialect-specific schema.
2. Acquire one or more underlying handles (a single `better-sqlite3` Database for SQLite; a connection from a pool for `pg`/`mysql2`).
3. Apply per-connection setup: foreign-key pragmas, time-zone settings, search_path, etc. Documented per driver.
4. Return a `DriverConnection`.

### `select(sql, bindings)`

1. Prepare or reuse the statement (driver-internal cache permitted).
2. Bind values in order; raise on arity mismatch.
3. Execute; collect all rows into an array. (Streaming variants live in higher silos — `chunkById`, `lazy`, `cursor` — and reuse this method or extend the driver via opt-in interfaces.)
4. Convert dialect-specific scalar types to the `Binding` union. See "Type coercion" below.
5. Return the array.

### `insert(sql, bindings, returning?)`

1. Same prep + bind as `select`.
2. Execute.
3. If `returning === 'id'`:
   - SQLite: read `lastInsertRowid` from the run result.
   - Postgres: append `RETURNING <pk>` _during compilation_ (Grammar's job) and read row 0 column 0.
   - MySQL: read `insertId`.
4. Return that id or `undefined`.

### `affecting(sql, bindings)`

1. Same prep + bind.
2. Execute.
3. Return the affected/changed row count reported by the driver (`changes`, `rowCount`, `affectedRows`).

### `statement(sql, bindings)`

1. Same prep + bind. (DDL typically has no bindings; the parameter exists for symmetry.)
2. Execute. Discard the result.

### `beginTransaction(savepointName)`

1. If `savepointName` is `null`:
   - Issue `BEGIN`. (Postgres: `BEGIN`; MySQL: `START TRANSACTION`; SQLite: `BEGIN`.)
2. Otherwise, issue `SAVEPOINT <savepointName>`.

### `commit(savepointName)`

1. If `savepointName` is `null`: `COMMIT`.
2. Otherwise: `RELEASE SAVEPOINT <savepointName>`.

### `rollback(savepointName)`

1. If `savepointName` is `null`: `ROLLBACK`.
2. Otherwise: `ROLLBACK TO SAVEPOINT <savepointName>`.

### Type coercion (driver → core)

| Database type                       | Returned as                                                |
| ----------------------------------- | ---------------------------------------------------------- |
| INTEGER (small)                     | `number`                                                   |
| INTEGER (> Number.MAX_SAFE_INTEGER) | `bigint`                                                   |
| REAL / DOUBLE / FLOAT               | `number`                                                   |
| TEXT / VARCHAR / CHAR               | `string`                                                   |
| BLOB / BYTEA                        | `Uint8Array`                                               |
| DATETIME / TIMESTAMP                | `Date` (UTC)                                               |
| BOOLEAN                             | `boolean` (driver-mapped from 0/1 if needed)               |
| NULL                                | `null`                                                     |
| JSON / JSONB                        | `string` (parsed by Eloquent casts, **not** by the driver) |

The driver returns _raw_ values. Casting, JSON parsing, accessor evaluation are all higher-layer concerns.

## 5. Edge Cases

| #         | Trigger                                                                    | Expected behaviour                                                                         | Fixture                         |
| --------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------- |
| EC-DRV-01 | `select` against a table with zero rows                                    | Returns `[]`. Never `null`.                                                                | `driver.select.empty`           |
| EC-DRV-02 | `insert` into a table without an auto-increment PK, with `returning: 'id'` | Returns `undefined`.                                                                       | `driver.insert.no_pk`           |
| EC-DRV-03 | `affecting` UPDATE that matches zero rows                                  | Returns `0`. Never `undefined`.                                                            | `driver.affecting.zero`         |
| EC-DRV-04 | `bigint` binding > `Number.MAX_SAFE_INTEGER`                               | Bound as exact integer. Returned as `bigint`, not `number`.                                | `driver.binding.bigint`         |
| EC-DRV-05 | `Uint8Array` binding round-trip                                            | Same bytes returned.                                                                       | `driver.binding.bytes`          |
| EC-DRV-06 | `Date` binding                                                             | Stored in UTC; returned as `Date` in UTC.                                                  | `driver.binding.date`           |
| EC-DRV-07 | Nested transactions                                                        | Inner uses a SAVEPOINT; outer rollback discards inner; inner rollback leaves outer intact. | `driver.tx.nested`              |
| EC-DRV-08 | Calling any method after `release()`                                       | Driver throws `ConnectionClosedError`. Not undefined behaviour.                            | `driver.release.use_after`      |
| EC-DRV-09 | Bind-arity mismatch                                                        | Driver throws `BindingArityError` synchronously _before_ sending the query.                | `driver.binding.arity_mismatch` |
| EC-DRV-10 | A row has a column whose value is `NULL`                                   | The row object's property value is `null`, not `undefined`. The property is _present_.     | `driver.select.null_column`     |

## 6. Dependencies

- `00-glossary` (term definitions only)

This silo has no other silo dependencies — it sits at the bottom of the DAG.

## 7. SQL Mapping

Not applicable. The driver receives pre-compiled SQL.

## 8. Fixtures

`docs/fixtures/scenarios/driver/*.json`. The driver fixtures are runtime fixtures (they require an actual database) and live alongside each driver package's integration tests in addition to the central directory.

## 9. Conformance Checklist

A port's driver implementation is conformant when all of the following pass:

- `driver.select.empty`
- `driver.select.null_column`
- `driver.insert.no_pk`
- `driver.insert.with_pk`
- `driver.affecting.zero`
- `driver.affecting.update`
- `driver.binding.bigint`
- `driver.binding.bytes`
- `driver.binding.date`
- `driver.binding.arity_mismatch`
- `driver.tx.commit`
- `driver.tx.rollback`
- `driver.tx.nested`
- `driver.release.idempotent`
- `driver.release.use_after`

## 10. Port Notes

- **Python:** `sqlite3` is bytes-string-typed for BLOBs; `psycopg` returns `memoryview`. Coerce both to `bytes`.
- **Go:** `database/sql.Rows.Scan` requires destination addresses. Synthesise them per-row from the column metadata, not from a `Row` struct.
- **Rust:** model `Binding` as an `enum`; provide `From<T>` impls; export the equivalent of `Driver`/`DriverConnection` as `async_trait`s.
- **Connection pooling:** is _not_ part of this contract. A driver may be backed by a pool internally, but `connect()` returns a _single-use logical connection_. Pool semantics belong in the Connection layer.
