import { DatabaseSync, type StatementSync } from 'node:sqlite';

import {
  BindingArityError,
  ConnectionClosedError,
  type Binding,
  type Dialect,
  type Driver,
  type DriverConfig,
  type DriverConnection,
  type Row,
} from '@melloquent/core';

import { SqliteGrammar } from './SqliteGrammar.ts';

/**
 * User-facing configuration for a SQLite connection.
 *
 * Implemented on Node 24's built-in `node:sqlite` module — no native build
 * step required. The module is currently behind an experimental flag at
 * runtime; the driver tolerates the warning emitted on import.
 *
 * The Manager-facing `SqliteConfig` adds the `driver` discriminator on top
 * of these options. Consumers pass `SqliteOptions` to `sqlite(...)` and the
 * factory wraps it.
 */
export interface SqliteOptions {
  readonly filename: string;
  readonly readonly?: boolean;
  /**
   * Whether to enable foreign-key enforcement (`PRAGMA foreign_keys = ON`).
   * Defaults to `true` — SQLite ships with the pragma OFF and we want the
   * Eloquent-shaped behaviour by default.
   */
  readonly foreignKeys?: boolean;
}

/** The full Manager-facing config: SqliteOptions + the dialect tag. */
export interface SqliteConfig extends DriverConfig, SqliteOptions {
  readonly driver: 'sqlite';
}

export class SqliteDriver implements Driver {
  public readonly dialect: Dialect = 'sqlite';
  public readonly grammar: SqliteGrammar;

  public constructor() {
    this.grammar = new SqliteGrammar();
  }

  public connect(config: DriverConfig): Promise<DriverConnection> {
    const cfg = config as SqliteConfig;
    const db = new DatabaseSync(cfg.filename, {
      readOnly: cfg.readonly ?? false,
    });
    if (cfg.foreignKeys !== false) {
      db.exec('PRAGMA foreign_keys = ON');
    }
    return Promise.resolve(new SqliteConnection(db));
  }
}

/**
 * Public factory: returns the `ConnectionFactory` payload that the Manager
 * expects.
 */
export function sqlite(options: SqliteOptions): {
  readonly driver: SqliteDriver;
  readonly config: SqliteConfig;
} {
  const fullConfig: SqliteConfig = { ...options, driver: 'sqlite' };
  return {
    driver: new SqliteDriver(),
    config: fullConfig,
  };
}

/* ─── DriverConnection implementation ────────────────────────────── */

class SqliteConnection implements DriverConnection {
  private db: DatabaseSync | null;
  private readonly statementCache = new Map<string, StatementSync>();

  public constructor(db: DatabaseSync) {
    this.db = db;
  }

  public select<R extends Row = Row>(sql: string, bindings: readonly Binding[]): Promise<R[]> {
    const stmt = this.prepare(sql);
    const args = this.materialize(bindings);
    this.checkArity(sql, args);
    const rows = stmt.all(...args) as unknown as R[];
    return Promise.resolve(rows);
  }

  public insert(
    sql: string,
    bindings: readonly Binding[],
    returning?: 'id',
  ): Promise<number | bigint | undefined> {
    const stmt = this.prepare(sql);
    const args = this.materialize(bindings);
    this.checkArity(sql, args);
    const result = stmt.run(...args);
    if (returning !== 'id') return Promise.resolve(undefined);
    const id = result.lastInsertRowid;
    return Promise.resolve(id === 0 || id === 0n ? undefined : id);
  }

  public affecting(sql: string, bindings: readonly Binding[]): Promise<number> {
    const stmt = this.prepare(sql);
    const args = this.materialize(bindings);
    this.checkArity(sql, args);
    const result = stmt.run(...args);
    // node:sqlite returns `changes` as a bigint
    return Promise.resolve(Number(result.changes));
  }

  public statement(sql: string, bindings: readonly Binding[]): Promise<void> {
    if (bindings.length === 0) {
      this.requireDb().exec(sql);
    } else {
      const stmt = this.prepare(sql);
      const args = this.materialize(bindings);
      this.checkArity(sql, args);
      stmt.run(...args);
    }
    return Promise.resolve();
  }

  public beginTransaction(savepointName: string | null): Promise<void> {
    const db = this.requireDb();
    if (savepointName === null) {
      db.exec('BEGIN');
    } else {
      db.exec(`SAVEPOINT ${quoteIdent(savepointName)}`);
    }
    return Promise.resolve();
  }

  public commit(savepointName: string | null): Promise<void> {
    const db = this.requireDb();
    if (savepointName === null) {
      db.exec('COMMIT');
    } else {
      db.exec(`RELEASE SAVEPOINT ${quoteIdent(savepointName)}`);
    }
    return Promise.resolve();
  }

  public rollback(savepointName: string | null): Promise<void> {
    const db = this.requireDb();
    if (savepointName === null) {
      db.exec('ROLLBACK');
    } else {
      db.exec(`ROLLBACK TO SAVEPOINT ${quoteIdent(savepointName)}`);
    }
    return Promise.resolve();
  }

  public release(): Promise<void> {
    if (this.db === null) return Promise.resolve();
    this.statementCache.clear();
    this.db.close();
    this.db = null;
    return Promise.resolve();
  }

  /* ─── helpers ──────────────────────────────────────────────────── */

  private prepare(sql: string): StatementSync {
    const db = this.requireDb();
    const cached = this.statementCache.get(sql);
    if (cached !== undefined) return cached;
    const stmt = db.prepare(sql);
    this.statementCache.set(sql, stmt);
    return stmt;
  }

  /** Returns the underlying handle or throws ConnectionClosedError. */
  private requireDb(): DatabaseSync {
    if (this.db === null) throw new ConnectionClosedError();
    return this.db;
  }

  /**
   * Convert melloquent-shape bindings to node:sqlite-shape bindings.
   *
   * - Date            → ISO-8601 UTC string (round-trips via the `datetime` cast)
   * - boolean         → 0/1
   * - Uint8Array      → forwarded as-is (node:sqlite accepts BLOBs)
   * - bigint/number/string/null — forwarded as-is
   */
  private materialize(
    bindings: readonly Binding[],
  ): (string | number | bigint | Uint8Array | null)[] {
    return bindings.map((b) => {
      if (b === null) return null;
      if (b instanceof Date) return b.toISOString();
      if (typeof b === 'boolean') return b ? 1 : 0;
      if (b instanceof Uint8Array) return b;
      // string | number | bigint
      return b;
    });
  }

  private checkArity(sql: string, args: readonly unknown[]): void {
    const expected = (sql.match(/\?/g) ?? []).length;
    if (expected !== args.length) {
      throw new BindingArityError(expected, args.length);
    }
  }
}

function quoteIdent(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}
