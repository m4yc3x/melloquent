import type { Grammar } from '../grammar/Grammar.ts';
import type { Binding, Dialect, Row } from '../types.ts';

/**
 * The contract every database driver implements.
 *
 * See `docs/silos/19-driver-contract.md` for the normative specification.
 *
 * Conceptually a `Driver` is a *factory* for `DriverConnection`s. The driver
 * itself owns no live database handle — `connect()` does. This split lets the
 * Manager hold a long-lived driver, while individual logical Connections
 * acquire and release pooled handles.
 */
export interface Driver {
  /** Dialect this driver speaks. Pairs 1:1 with `grammar.dialect`. */
  readonly dialect: Dialect;

  /** The grammar used to compile AST → SQL for this driver's dialect. */
  readonly grammar: Grammar;

  /** Acquire a connection for use by a single logical Connection. */
  connect: (config: DriverConfig) => Promise<DriverConnection>;
}

/**
 * Driver-specific configuration. Each driver narrows this further via its own
 * declared shape; the core only requires the discriminator.
 */
export interface DriverConfig {
  readonly driver: string;
  readonly [key: string]: unknown;
}

/**
 * A single live link to a database. Owned by exactly one logical Connection
 * at a time; concurrent use across Connections is undefined behaviour.
 *
 * See silo 19 for the full method-by-method specification.
 */
export interface DriverConnection {
  /** Run a query expected to return rows. Always returns an array (possibly empty). */
  select: <R extends Row = Row>(sql: string, bindings: readonly Binding[]) => Promise<R[]>;

  /**
   * Run an INSERT.
   *
   * If `returning === 'id'` and the table has an auto-increment primary key,
   * resolves to the new id. Otherwise resolves to `undefined`.
   */
  insert: (
    sql: string,
    bindings: readonly Binding[],
    returning?: 'id',
  ) => Promise<number | bigint | undefined>;

  /** Run an UPDATE/DELETE. Returns the affected row count. */
  affecting: (sql: string, bindings: readonly Binding[]) => Promise<number>;

  /** Run a statement with no result and no row count (DDL, PRAGMA). */
  statement: (sql: string, bindings: readonly Binding[]) => Promise<void>;

  /**
   * Begin a transaction or savepoint.
   *
   * @param savepointName  null  → outermost transaction (BEGIN)
   *                       string → SAVEPOINT &lt;name&gt;
   */
  beginTransaction: (savepointName: string | null) => Promise<void>;

  /** Commit a transaction or release a savepoint. */
  commit: (savepointName: string | null) => Promise<void>;

  /** Rollback a transaction or rollback to a savepoint. */
  rollback: (savepointName: string | null) => Promise<void>;

  /**
   * Release the underlying handle back to its pool. Idempotent.
   *
   * After release, every other method MUST throw `ConnectionClosedError`.
   */
  release: () => Promise<void>;
}
