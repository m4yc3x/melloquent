import { ModelNotFoundError } from '../errors.ts';

import { type Expression, isExpression, raw } from './Expression.ts';
import {
  type AggregateClause,
  type FromClause,
  initialState,
  type JoinClauseNode,
  type JoinType,
  type LockMode,
  type OrderClause,
  type QueryState,
  type SelectExpression,
  type WhereNode,
} from './types.ts';

import type { Connection } from '../connection/Connection.ts';
import type {
  AttributeMap,
  Binding,
  BooleanOp,
  ComparisonOperator,
  Row,
  SortDirection,
  UpdateValues,
} from '../types.ts';

/**
 * Builder for the JoinClause's ON conditions.
 *
 * Returned via the callback form of `join()` so the caller can build a
 * compound ON without exposing the QueryBuilder's full where surface.
 */
export class JoinBuilder {
  private readonly conditions: WhereNode[] = [];

  public on(first: string, operator: ComparisonOperator, second: string): this {
    this.conditions.push({
      kind: 'column',
      boolean: 'and',
      not: false,
      first,
      operator,
      second,
    });
    return this;
  }

  public orOn(first: string, operator: ComparisonOperator, second: string): this {
    this.conditions.push({
      kind: 'column',
      boolean: 'or',
      not: false,
      first,
      operator,
      second,
    });
    return this;
  }

  /** @internal */
  public toConditions(): readonly WhereNode[] {
    return this.conditions;
  }
}

/**
 * Fluent, immutable query builder.
 *
 * Every chain method returns a *new* QueryBuilder whose state derives from
 * the receiver's state. This makes queries safe to share, branch, and pass
 * across module boundaries.
 *
 * Execution methods (`get`, `first`, `count`, `insert`, `update`, `delete`)
 * require a Connection — set via the constructor. Connection-less builders
 * (used by tests + the Eloquent layer for AST construction) compile to SQL
 * via `Connection.grammar.compileSelect(builder.state)`.
 */
export class QueryBuilder {
  /** @internal */
  public readonly state: QueryState;

  private readonly connection: Connection | undefined;

  public constructor(connection: Connection | undefined, state: QueryState = initialState) {
    this.connection = connection;
    this.state = state;
  }

  /** Internal clone helper — every chain method goes through this. */
  private clone(patch: Partial<QueryState>): QueryBuilder {
    return new QueryBuilder(this.connection, { ...this.state, ...patch });
  }

  /* ─── from / table ─────────────────────────────────────────────── */

  public from(table: string | Expression, alias?: string): QueryBuilder {
    const fromClause: FromClause = alias === undefined ? { table } : { table, alias };
    return this.clone({ from: fromClause });
  }

  public table(table: string, alias?: string): QueryBuilder {
    return this.from(table, alias);
  }

  /* ─── select ───────────────────────────────────────────────────── */

  public select(...columns: readonly SelectExpression[]): QueryBuilder {
    const cols = columns.length === 0 ? (['*'] as readonly SelectExpression[]) : columns;
    return this.clone({ columns: cols });
  }

  public addSelect(...columns: readonly SelectExpression[]): QueryBuilder {
    const existing = this.state.columns ?? [];
    return this.clone({ columns: [...existing, ...columns] });
  }

  public distinct(): QueryBuilder {
    return this.clone({ distinct: true });
  }

  public selectRaw(sql: string, bindings: readonly Binding[] = []): QueryBuilder {
    return this.addSelect(raw(sql, bindings));
  }

  /* ─── where ────────────────────────────────────────────────────── */

  /**
   * Basic where. Three call shapes:
   *   - `where(col, op, value)`
   *   - `where(col, value)`         → operator defaults to `=`
   *   - `where((q) => { … })`        → grouped sub-query
   *
   * The boolean conjunction defaults to `and`; use {@link orWhere} for `or`.
   *
   * The `operatorOrValue` parameter intentionally accepts `string | Binding | Expression`
   * — the `ComparisonOperator` literal subset is subsumed by `string` (in `Binding`),
   * which the runtime disambiguates by arity. We disable the redundancy lint
   * accordingly; the runtime branch is the source of truth.
   */

  public where(
    column: string | ((q: QueryBuilder) => void),
    operatorOrValue?: Binding | Expression,
    value?: Binding | Expression,
  ): QueryBuilder {
    return this.addWhere('and', false, column, operatorOrValue, value);
  }

  public orWhere(
    column: string | ((q: QueryBuilder) => void),
    operatorOrValue?: Binding | Expression,
    value?: Binding | Expression,
  ): QueryBuilder {
    return this.addWhere('or', false, column, operatorOrValue, value);
  }

  public whereNot(
    column: string | ((q: QueryBuilder) => void),
    operatorOrValue?: Binding | Expression,
    value?: Binding | Expression,
  ): QueryBuilder {
    return this.addWhere('and', true, column, operatorOrValue, value);
  }

  private addWhere(
    boolean: BooleanOp,
    not: boolean,
    column: string | ((q: QueryBuilder) => void),
    operatorOrValue: Binding | Expression | undefined,
    value: Binding | Expression | undefined,
  ): QueryBuilder {
    if (typeof column === 'function') {
      const finalState = captureChain(this.connection, column);
      const node: WhereNode = {
        kind: 'nested',
        boolean,
        not,
        state: finalState,
      };
      return this.appendWhere(node);
    }

    let operator: ComparisonOperator;
    let val: Binding | Expression;

    if (value === undefined) {
      operator = '=';
      val = operatorOrValue as Binding | Expression;
    } else {
      operator = operatorOrValue as ComparisonOperator;
      val = value;
    }

    const node: WhereNode = {
      kind: 'basic',
      boolean,
      not,
      column,
      operator,
      value: val,
    };
    return this.appendWhere(node);
  }

  public whereIn(column: string, values: readonly Binding[]): QueryBuilder {
    return this.appendWhere({ kind: 'in', boolean: 'and', not: false, column, values });
  }

  public whereNotIn(column: string, values: readonly Binding[]): QueryBuilder {
    return this.appendWhere({ kind: 'in', boolean: 'and', not: true, column, values });
  }

  public orWhereIn(column: string, values: readonly Binding[]): QueryBuilder {
    return this.appendWhere({ kind: 'in', boolean: 'or', not: false, column, values });
  }

  public whereNull(column: string): QueryBuilder {
    return this.appendWhere({ kind: 'null', boolean: 'and', not: false, column });
  }

  public whereNotNull(column: string): QueryBuilder {
    return this.appendWhere({ kind: 'null', boolean: 'and', not: true, column });
  }

  public orWhereNull(column: string): QueryBuilder {
    return this.appendWhere({ kind: 'null', boolean: 'or', not: false, column });
  }

  public whereBetween(column: string, range: readonly [Binding, Binding]): QueryBuilder {
    const [low, high] = range;
    return this.appendWhere({ kind: 'between', boolean: 'and', not: false, column, low, high });
  }

  public whereNotBetween(column: string, range: readonly [Binding, Binding]): QueryBuilder {
    const [low, high] = range;
    return this.appendWhere({ kind: 'between', boolean: 'and', not: true, column, low, high });
  }

  public whereColumn(first: string, operator: ComparisonOperator, second: string): QueryBuilder {
    return this.appendWhere({
      kind: 'column',
      boolean: 'and',
      not: false,
      first,
      operator,
      second,
    });
  }

  public whereExists(callback: (q: QueryBuilder) => void): QueryBuilder {
    const finalState = captureChain(this.connection, callback);
    return this.appendWhere({
      kind: 'exists',
      boolean: 'and',
      not: false,
      state: finalState,
    });
  }

  public whereRaw(sql: string, bindings: readonly Binding[] = []): QueryBuilder {
    return this.appendWhere({ kind: 'raw', boolean: 'and', not: false, sql, bindings });
  }

  private appendWhere(node: WhereNode): QueryBuilder {
    return this.clone({ wheres: [...this.state.wheres, node] });
  }

  /* ─── joins ────────────────────────────────────────────────────── */

  public join(
    table: string,
    first: string | ((j: JoinBuilder) => void),
    operator?: ComparisonOperator,
    second?: string,
    type: JoinType = 'inner',
  ): QueryBuilder {
    return this.addJoin(type, table, first, operator, second);
  }

  public leftJoin(
    table: string,
    first: string | ((j: JoinBuilder) => void),
    operator?: ComparisonOperator,
    second?: string,
  ): QueryBuilder {
    return this.join(table, first, operator, second, 'left');
  }

  public rightJoin(
    table: string,
    first: string | ((j: JoinBuilder) => void),
    operator?: ComparisonOperator,
    second?: string,
  ): QueryBuilder {
    return this.join(table, first, operator, second, 'right');
  }

  public crossJoin(table: string): QueryBuilder {
    const node: JoinClauseNode = { type: 'cross', table, on: [] };
    return this.clone({ joins: [...this.state.joins, node] });
  }

  private addJoin(
    type: JoinType,
    table: string,
    first: string | ((j: JoinBuilder) => void),
    operator: ComparisonOperator | undefined,
    second: string | undefined,
  ): QueryBuilder {
    let on: readonly WhereNode[];
    if (typeof first === 'function') {
      const builder = new JoinBuilder();
      first(builder);
      on = builder.toConditions();
    } else {
      if (operator === undefined || second === undefined) {
        throw new TypeError(
          'join() requires (table, first, operator, second) when not using callback form',
        );
      }
      on = [
        {
          kind: 'column',
          boolean: 'and',
          not: false,
          first,
          operator,
          second,
        },
      ];
    }
    const node: JoinClauseNode = { type, table, on };
    return this.clone({ joins: [...this.state.joins, node] });
  }

  /* ─── group / having ───────────────────────────────────────────── */

  public groupBy(...columns: readonly (string | Expression)[]): QueryBuilder {
    return this.clone({ groups: [...this.state.groups, ...columns] });
  }

  public having(column: string, operator: ComparisonOperator, value: Binding): QueryBuilder {
    const node: WhereNode = {
      kind: 'basic',
      boolean: 'and',
      not: false,
      column,
      operator,
      value,
    };
    return this.clone({ havings: [...this.state.havings, node] });
  }

  /* ─── order / limit / offset ───────────────────────────────────── */

  public orderBy(column: string | Expression, direction: SortDirection = 'asc'): QueryBuilder {
    const node: OrderClause = { column, direction };
    return this.clone({ orders: [...this.state.orders, node] });
  }

  public orderByDesc(column: string | Expression): QueryBuilder {
    return this.orderBy(column, 'desc');
  }

  public latest(column = 'created_at'): QueryBuilder {
    return this.orderByDesc(column);
  }

  public oldest(column = 'created_at'): QueryBuilder {
    return this.orderBy(column, 'asc');
  }

  public limit(n: number): QueryBuilder {
    if (!Number.isInteger(n) || n < 0) {
      throw new RangeError(`limit must be a non-negative integer, got ${String(n)}`);
    }
    return this.clone({ limit: n });
  }

  public take(n: number): QueryBuilder {
    return this.limit(n);
  }

  public offset(n: number): QueryBuilder {
    if (!Number.isInteger(n) || n < 0) {
      throw new RangeError(`offset must be a non-negative integer, got ${String(n)}`);
    }
    return this.clone({ offset: n });
  }

  public skip(n: number): QueryBuilder {
    return this.offset(n);
  }

  public forPage(page: number, perPage: number): QueryBuilder {
    if (page < 1) throw new RangeError('page must be >= 1');
    if (perPage < 1) throw new RangeError('perPage must be >= 1');
    return this.offset((page - 1) * perPage).limit(perPage);
  }

  /* ─── locking ──────────────────────────────────────────────────── */

  public lockForUpdate(): QueryBuilder {
    return this.clone({ lock: 'update' satisfies LockMode });
  }

  public sharedLock(): QueryBuilder {
    return this.clone({ lock: 'share' satisfies LockMode });
  }

  /* ─── conditional ──────────────────────────────────────────────── */

  public when<T>(
    condition: T,
    truthy: (q: QueryBuilder, value: NonNullable<T>) => QueryBuilder,
    falsy?: (q: QueryBuilder) => QueryBuilder,
  ): QueryBuilder {
    if (
      condition !== false &&
      condition !== null &&
      condition !== undefined &&
      condition !== 0 &&
      condition !== ''
    ) {
      return truthy(this, condition);
    }
    return falsy ? falsy(this) : this;
  }

  /* ─── execution: requires connection ───────────────────────────── */

  private requireConnection(): Connection {
    if (this.connection === undefined) {
      throw new Error('QueryBuilder has no connection bound; cannot execute.');
    }
    return this.connection;
  }

  public toSql(): { readonly sql: string; readonly bindings: readonly Binding[] } {
    const connection = this.requireConnection();
    const compiled = connection.grammar.compileSelect(this.state);
    return { sql: compiled.sql, bindings: compiled.bindings };
  }

  public async get<R extends Row = Row>(): Promise<R[]> {
    const connection = this.requireConnection();
    const compiled = connection.grammar.compileSelect(this.state);
    return connection.select<R>(compiled.sql, compiled.bindings);
  }

  public async first<R extends Row = Row>(): Promise<R | null> {
    const limited = this.limit(1);
    const rows = await limited.get<R>();
    return rows[0] ?? null;
  }

  public async firstOrFail<R extends Row = Row>(): Promise<R> {
    const result = await this.first<R>();
    if (result === null) {
      throw new ModelNotFoundError(this.fromTableLabel());
    }
    return result;
  }

  /** Best-effort string for the FROM table — used in error messages only. */
  private fromTableLabel(): string {
    const from = this.state.from;
    if (from === undefined) return '<unknown>';
    return typeof from.table === 'string' ? from.table : from.table.sql;
  }

  public async value<T = Binding>(column: string): Promise<T | null> {
    const row = await this.select(column).first();
    if (row === null) return null;
    const v = (row as Record<string, unknown>)[column];
    return v === undefined ? null : (v as T);
  }

  public async pluck<T = Binding>(column: string): Promise<T[]> {
    const rows = await this.select(column).get();
    return rows.map((r) => (r as Record<string, unknown>)[column] as T);
  }

  /* ─── aggregates ───────────────────────────────────────────────── */

  public async count(column = '*'): Promise<number> {
    return this.runAggregate('count', column);
  }

  public async sum(column: string): Promise<number> {
    return this.runAggregate('sum', column);
  }

  public async avg(column: string): Promise<number> {
    return this.runAggregate('avg', column);
  }

  public async min(column: string): Promise<number> {
    return this.runAggregate('min', column);
  }

  public async max(column: string): Promise<number> {
    return this.runAggregate('max', column);
  }

  public async exists(): Promise<boolean> {
    const connection = this.requireConnection();
    const compiled = connection.grammar.compileExists(this.state);
    const rows = await connection.select(compiled.sql, compiled.bindings);
    const value = rows[0]?.['exists_'];
    if (value === undefined || value === null) return false;
    if (typeof value === 'boolean') return value;
    if (typeof value === 'number' || typeof value === 'bigint') return Number(value) !== 0;
    if (typeof value === 'string')
      return value === '1' || value.toLowerCase() === 'true' || value === 't';
    return false;
  }

  public async doesntExist(): Promise<boolean> {
    return !(await this.exists());
  }

  private async runAggregate(fn: AggregateClause['fn'], column: string): Promise<number> {
    const cols: readonly SelectExpression[] = column === '*' ? [] : [column];
    const aggState: QueryState = {
      ...this.state,
      aggregate: { fn, columns: cols },
      orders: [],
      limit: undefined,
      offset: undefined,
    };
    const connection = this.requireConnection();
    const compiled = connection.grammar.compileSelect(aggState);
    const rows = await connection.select(compiled.sql, compiled.bindings);
    const value = rows[0]?.['aggregate'];
    if (value === undefined || value === null) return 0;
    if (typeof value === 'bigint') return Number(value);
    if (typeof value === 'number') return value;
    if (typeof value === 'string') return Number(value);
    return 0;
  }

  /* ─── inserts / updates / deletes ──────────────────────────────── */

  public async insert(row: AttributeMap | readonly AttributeMap[]): Promise<void> {
    const rows = Array.isArray(row) ? row : [row];
    if (rows.length === 0) return;
    const connection = this.requireConnection();
    const compiled = connection.grammar.compileInsert(this.state, rows);
    await connection.insert(compiled.sql, compiled.bindings);
  }

  public async insertGetId(row: AttributeMap, primaryKey = 'id'): Promise<number | bigint> {
    const connection = this.requireConnection();
    const compiled = connection.grammar.compileInsertGetId(this.state, row, primaryKey);
    const id = await connection.insert(compiled.sql, compiled.bindings, 'id');
    if (id === undefined) {
      throw new Error(
        'Driver did not return an inserted id; check that the table has an auto-increment primary key.',
      );
    }
    return id;
  }

  public async update(values: UpdateValues): Promise<number> {
    const connection = this.requireConnection();
    const compiled = connection.grammar.compileUpdate(this.state, values);
    return connection.affecting(compiled.sql, compiled.bindings);
  }

  public async delete(): Promise<number> {
    const connection = this.requireConnection();
    const compiled = connection.grammar.compileDelete(this.state);
    return connection.affecting(compiled.sql, compiled.bindings);
  }

  public async increment(column: string, by = 1): Promise<number> {
    const wrapped = this.requireConnection().grammar.wrap(column);
    return this.update({ [column]: raw(`${wrapped} + ?`, [by]) });
  }

  public async decrement(column: string, by = 1): Promise<number> {
    const wrapped = this.requireConnection().grammar.wrap(column);
    return this.update({ [column]: raw(`${wrapped} - ?`, [by]) });
  }
}

/**
 * Create a fresh, connection-less builder. Useful in tests and in places that
 * just need to compile to SQL without executing.
 */
export function builder(): QueryBuilder {
  return new QueryBuilder(undefined);
}

/**
 * Run a callback with a sub-builder and return the resulting QueryState.
 *
 * The QueryBuilder is immutable — every method returns a new instance — but
 * the public callback ergonomics (Eloquent-style `$q->where(...)`) want
 * mutation-by-reference. We bridge the two with a `Proxy` that catches every
 * method call on the inner builder, executes it against the *current*
 * builder, and updates the captured reference if the result is a new builder.
 *
 * The callback never sees the proxy machinery; from its perspective, `q` is
 * a normal QueryBuilder whose chain methods compose naturally.
 */
function captureChain(
  connection: Connection | undefined,
  callback: (q: QueryBuilder) => void,
): QueryState {
  let current = new QueryBuilder(connection, initialState);
  const proxy = new Proxy(current, {
    get(_target, prop, _receiver): unknown {
      const value = Reflect.get(current, prop, current) as unknown;
      if (typeof value === 'function') {
        return (...args: unknown[]): unknown => {
          const result = (value as (...a: unknown[]) => unknown).apply(current, args);
          if (result instanceof QueryBuilder) {
            current = result;
            return proxy;
          }
          return result;
        };
      }
      return value;
    },
  });
  callback(proxy);
  return current.state;
}

/* re-export raw helper for convenience at this layer */
export { isExpression, raw };
export type { Expression };
