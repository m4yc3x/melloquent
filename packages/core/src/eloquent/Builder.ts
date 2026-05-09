import { ModelNotFoundError } from '../errors.ts';
import { QueryBuilder } from '../query/QueryBuilder.ts';

import type { Connection } from '../connection/Connection.ts';
import type { Binding } from '../types.ts';
import type { Model, ModelStatic } from './Model.ts';

/**
 * Model-aware query builder.
 *
 * Wraps a `QueryBuilder` rather than extending it: the underlying state is
 * still immutable and shared safely, but the Builder's terminal methods
 * (`get`, `first`, …) hydrate Model instances instead of returning raw rows.
 *
 * The fluent surface mirrors QueryBuilder's so chains read identically. We
 * generate the proxy methods explicitly (rather than via a `Proxy`) so the
 * type system sees them and refactors find them.
 */
export class Builder<T extends Model> {
  private readonly modelCtor: ModelStatic<T>;
  private query: QueryBuilder;

  public constructor(connection: Connection, modelCtor: ModelStatic<T>) {
    this.modelCtor = modelCtor;
    this.query = new QueryBuilder(connection);
  }

  /* ─── delegated chain methods (return this for ergonomic chaining) ── */

  public from(table: string, alias?: string): this {
    this.query = this.query.from(table, alias);
    return this;
  }

  public select(...columns: string[]): this {
    this.query = this.query.select(...columns);
    return this;
  }

  public distinct(): this {
    this.query = this.query.distinct();
    return this;
  }

  public where(
    column: string | ((q: QueryBuilder) => void),
    operatorOrValue?: Binding,
    value?: Binding,
  ): this {
    this.query =
      value === undefined
        ? this.query.where(column, operatorOrValue)
        : this.query.where(column, operatorOrValue, value);
    return this;
  }

  public orWhere(
    column: string | ((q: QueryBuilder) => void),
    operatorOrValue?: Binding,
    value?: Binding,
  ): this {
    this.query =
      value === undefined
        ? this.query.orWhere(column, operatorOrValue)
        : this.query.orWhere(column, operatorOrValue, value);
    return this;
  }

  public whereIn(column: string, values: readonly Binding[]): this {
    this.query = this.query.whereIn(column, values);
    return this;
  }

  public whereNull(column: string): this {
    this.query = this.query.whereNull(column);
    return this;
  }

  public whereNotNull(column: string): this {
    this.query = this.query.whereNotNull(column);
    return this;
  }

  public whereBetween(column: string, range: readonly [Binding, Binding]): this {
    this.query = this.query.whereBetween(column, range);
    return this;
  }

  public orderBy(column: string, direction: 'asc' | 'desc' = 'asc'): this {
    this.query = this.query.orderBy(column, direction);
    return this;
  }

  public orderByDesc(column: string): this {
    this.query = this.query.orderByDesc(column);
    return this;
  }

  public latest(column?: string): this {
    this.query = this.query.latest(column);
    return this;
  }

  public limit(n: number): this {
    this.query = this.query.limit(n);
    return this;
  }

  public offset(n: number): this {
    this.query = this.query.offset(n);
    return this;
  }

  public groupBy(...columns: string[]): this {
    this.query = this.query.groupBy(...columns);
    return this;
  }

  /* ─── terminal methods — hydrate models ───────────────────────── */

  public async get(): Promise<T[]> {
    const rows = await this.query.get();
    return this.modelCtor.hydrateMany(rows);
  }

  public async first(): Promise<T | null> {
    const row = await this.query.first();
    return row === null ? null : this.modelCtor.hydrate(row);
  }

  public async firstOrFail(): Promise<T> {
    const result = await this.first();
    if (result === null) throw new ModelNotFoundError(this.modelCtor.name);
    return result;
  }

  public async count(column = '*'): Promise<number> {
    return this.query.count(column);
  }

  public async exists(): Promise<boolean> {
    return this.query.exists();
  }

  public async doesntExist(): Promise<boolean> {
    return this.query.doesntExist();
  }

  /* ─── insert / update / delete via underlying QueryBuilder ────── */

  public async insert(
    rows: Record<string, Binding> | readonly Record<string, Binding>[],
  ): Promise<void> {
    await this.query.insert(rows);
  }

  public async insertGetId(
    row: Record<string, Binding>,
    primaryKey?: string,
  ): Promise<number | bigint> {
    return this.query.insertGetId(row, primaryKey);
  }

  public async update(values: Record<string, Binding>): Promise<number> {
    return this.query.update(values);
  }

  public async delete(): Promise<number> {
    return this.query.delete();
  }

  /** Compile to SQL without executing. */
  public toSql(): { readonly sql: string; readonly bindings: readonly Binding[] } {
    return this.query.toSql();
  }

  /** Escape hatch — get the underlying QueryBuilder. */
  public toQuery(): QueryBuilder {
    return this.query;
  }
}
