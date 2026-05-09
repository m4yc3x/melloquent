import { QueryBuilder } from '../query/QueryBuilder.ts';

import { EventBus } from './events.ts';

import type { Driver, DriverConfig, DriverConnection } from '../drivers/Driver.ts';
import type { Grammar } from '../grammar/Grammar.ts';
import type { Binding, Row } from '../types.ts';

/**
 * A logical connection. Bundles a `Driver` (vendor-specific I/O) with a
 * `Grammar` (vendor-specific SQL compilation), and exposes the four
 * fundamental query methods plus a transaction helper.
 *
 * Multiple QueryBuilders / Models share one Connection. The Connection holds
 * one DriverConnection which is acquired lazily on first query and reused
 * for the lifetime of the Connection (or until `release()`).
 *
 * For transactions, the Connection itself becomes the transaction handle —
 * passing a `Connection` into `Manager.transaction()` returns a Connection
 * that issues SAVEPOINT-bracketed queries; passing the Manager instead gives
 * a top-level transaction.
 */
export class Connection {
  public readonly grammar: Grammar;
  public readonly events: EventBus = new EventBus();

  private readonly driver: Driver;
  private readonly config: DriverConfig;
  private handle: DriverConnection | null = null;
  private savepointDepth = 0;

  public constructor(driver: Driver, config: DriverConfig) {
    this.driver = driver;
    this.grammar = driver.grammar;
    this.config = config;
  }

  /** Returns a connection-bound QueryBuilder. */
  public table(name: string, alias?: string): QueryBuilder {
    return new QueryBuilder(this).from(name, alias);
  }

  /* ─── core IO ──────────────────────────────────────────────────── */

  public async select<R extends Row = Row>(
    sql: string,
    bindings: readonly Binding[],
  ): Promise<R[]> {
    return this.run('select', sql, bindings, async (h) => h.select<R>(sql, bindings));
  }

  public async insert(
    sql: string,
    bindings: readonly Binding[],
    returning?: 'id',
  ): Promise<number | bigint | undefined> {
    return this.run('insert', sql, bindings, async (h) => h.insert(sql, bindings, returning));
  }

  public async affecting(sql: string, bindings: readonly Binding[]): Promise<number> {
    return this.run('affecting', sql, bindings, async (h) => h.affecting(sql, bindings));
  }

  public async statement(sql: string, bindings: readonly Binding[] = []): Promise<void> {
    return this.run('statement', sql, bindings, async (h) => h.statement(sql, bindings));
  }

  /* ─── transactions ─────────────────────────────────────────────── */

  /**
   * Run `fn` inside a transaction (or savepoint, if already inside one).
   *
   * On thrown errors, rolls back and re-throws. On success, commits.
   */
  public async transaction<T>(fn: (tx: Connection) => Promise<T>): Promise<T> {
    const handle = await this.acquire();
    const savepoint = this.savepointDepth === 0 ? null : `mello_sp_${String(this.savepointDepth)}`;
    this.savepointDepth += 1;

    await handle.beginTransaction(savepoint);
    this.events.emit('transactionBegin', { savepoint });

    try {
      const result = await fn(this);
      await handle.commit(savepoint);
      this.events.emit('transactionCommit', { savepoint });
      return result;
    } catch (err) {
      try {
        await handle.rollback(savepoint);
        this.events.emit('transactionRollback', { savepoint });
      } catch {
        // Swallow rollback errors so the original cause surfaces.
      }
      throw err;
    } finally {
      this.savepointDepth -= 1;
    }
  }

  /* ─── lifecycle ────────────────────────────────────────────────── */

  public async release(): Promise<void> {
    if (this.handle === null) return;
    const h = this.handle;
    this.handle = null;
    await h.release();
  }

  /* ─── internals ────────────────────────────────────────────────── */

  private async acquire(): Promise<DriverConnection> {
    this.handle ??= await this.driver.connect(this.config);
    return this.handle;
  }

  private async run<T>(
    _kind: 'select' | 'insert' | 'affecting' | 'statement',
    sql: string,
    bindings: readonly Binding[],
    op: (handle: DriverConnection) => Promise<T>,
  ): Promise<T> {
    const handle = await this.acquire();
    const start = performance.now();
    try {
      return await op(handle);
    } finally {
      const durationMs = performance.now() - start;
      this.events.emit('queryExecuted', {
        sql,
        bindings,
        durationMs,
      });
    }
  }
}
