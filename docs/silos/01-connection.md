# Silo: Connection (01)

## 1. Purpose

The Connection is the _runtime_ surface that the QueryBuilder, Eloquent Builder, and Migrator call into. It owns one DriverConnection at a time and adds three concerns the driver does not: lazy acquisition, transaction-depth bookkeeping, and a synchronous event bus for observability.

The Manager owns named Connections; user code typically never instantiates a Connection directly.

## 2. Inputs & Outputs

```ts
class Connection {
  readonly grammar: Grammar;
  readonly events: EventBus;

  constructor(driver: Driver, config: DriverConfig);

  table(name: string, alias?: string): QueryBuilder;

  select<R>(sql: string, bindings: ReadonlyArray<Binding>): Promise<R[]>;
  insert(sql, bindings, returning?: 'id'): Promise<number | bigint | undefined>;
  affecting(sql, bindings): Promise<number>;
  statement(sql, bindings?): Promise<void>;

  transaction<T>(fn: (tx: Connection) => Promise<T>): Promise<T>;

  release(): Promise<void>;
}

class Manager {
  constructor(config: ManagerConfig);
  boot(): this;
  static global(): Manager;
  connection(name?: string): Connection;
  transaction<T>(fn, name?): Promise<T>;
  dispose(): Promise<void>;
}

interface ManagerConfig {
  default: string;
  connections: Record<string, ConnectionFactory>;
}
```

`ConnectionFactory` is `{ driver: Driver, config: DriverConfig }` — produced by driver packages' factory helpers (`sqlite()`, `postgres()`, …).

## 3. Invariants

- **INV-CONN-1:** A Connection holds at most one live DriverConnection at any time.
- **INV-CONN-2:** Acquisition is lazy: `new Connection(...)` performs no I/O. The first call to a query method opens the underlying handle.
- **INV-CONN-3:** `release()` is idempotent. After release, a subsequent query call re-acquires from the driver.
- **INV-CONN-4:** `transaction(fn)` increments a depth counter on entry and decrements on exit. Depth 0 maps to a driver `BEGIN/COMMIT/ROLLBACK`; depth > 0 maps to SAVEPOINT operations with the name `mello_sp_<n>` (n is the depth before incrementing).
- **INV-CONN-5:** If `fn` throws inside a transaction, the Connection rolls back and re-throws the original error. Errors raised by the rollback itself are swallowed so the original cause surfaces.
- **INV-CONN-6:** `Manager.connection(name)` is memoised — the same Connection instance is returned for the same name within one Manager.
- **INV-CONN-7:** `Manager.global()` requires `boot()` to have been called on exactly one Manager since process start. Calling `boot()` on a second Manager replaces the global. `Manager.resetGlobal()` is exposed for tests only.
- **INV-CONN-8:** Every successful query method emits a `queryExecuted` event with `{sql, bindings, durationMs}`.

## 4. Algorithm / Behavior

### `connection.transaction(fn)`

```
handle ← acquire DriverConnection
savepoint ← (depth == 0) ? null : "mello_sp_" + depth
depth ← depth + 1
handle.beginTransaction(savepoint); emit transactionBegin(savepoint)
try:
  result ← await fn(this)
  handle.commit(savepoint); emit transactionCommit(savepoint)
  return result
catch err:
  try: handle.rollback(savepoint); emit transactionRollback(savepoint)
  except: swallow
  throw err
finally:
  depth ← depth - 1
```

### `manager.connection(name)`

```
if name in cache: return cache[name]
factory ← config.connections[name] or throw ConnectionNotConfiguredError
conn ← new Connection(factory.driver, factory.config)
cache[name] ← conn
return conn
```

### `manager.dispose()`

```
for each cached connection:
  await connection.release()
clear cache
```

## 5. Edge Cases

| #          | Trigger                                              | Expected behaviour                                                                 | Fixture                          |
| ---------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------- | -------------------------------- |
| EC-CONN-01 | `Manager.global()` before `boot()`                   | Throws with a clear "boot()" hint.                                                 | `connection.global.unbooted`     |
| EC-CONN-02 | Same name requested twice                            | Same Connection instance returned.                                                 | `connection.cache.identity`      |
| EC-CONN-03 | Connection released, then queried                    | Driver re-acquires; query succeeds.                                                | `connection.release.reacquire`   |
| EC-CONN-04 | Nested `transaction()` calls                         | Outer uses BEGIN/COMMIT; inner uses SAVEPOINT. Inner rollback leaves outer intact. | `connection.tx.nested`           |
| EC-CONN-05 | `fn` throws and rollback also throws                 | Original `fn` error surfaces; rollback error is swallowed.                         | `connection.tx.rollback_swallow` |
| EC-CONN-06 | `transaction(fn)` where `fn` resolves                | Commit fires; result returned.                                                     | `connection.tx.commit`           |
| EC-CONN-07 | Configured default name not present in `connections` | `new Manager(...)` throws synchronously.                                           | `connection.config.bad_default`  |

## 6. Dependencies

- `19-driver-contract` — Connection is a thin wrapper over `DriverConnection`.

## 7. SQL Mapping

Not applicable — Connection issues caller-supplied SQL; transaction begin/commit/rollback are emitted by the _driver_, not the connection.

## 8. Fixtures

`docs/fixtures/scenarios/connection/*.json`. These are runtime fixtures (require a real driver) and are usually exercised through the `@melloquent/sqlite` integration suite.

## 9. Conformance Checklist

- `connection.global.unbooted`
- `connection.cache.identity`
- `connection.release.reacquire`
- `connection.tx.commit`
- `connection.tx.rollback`
- `connection.tx.nested`
- `connection.tx.rollback_swallow`
- `connection.config.bad_default`

## 10. Port Notes

- The event bus is intentionally synchronous — listeners are expected to be cheap (timing, logging). A port that wants async observers should add a queue _outside_ the bus, not change the bus contract.
- Memoisation of `connection(name)` is per-Manager. Disposal cascades through the cache.
- The savepoint naming scheme (`mello_sp_<n>`) is normative so tools that scrape SQL logs can recognise it. Don't change it on a port.
