import { GrammarUnsupportedError } from '../errors.ts';
import { Expression, isExpression } from '../query/Expression.ts';

import { wrapIdentifier } from './identifier.ts';

import type {
  AggregateClause,
  FromClause,
  GroupByClause,
  JoinClauseNode,
  LockMode,
  OrderClause,
  QueryState,
  SelectExpression,
  WhereNode,
} from '../query/types.ts';
import type { AttributeMap, Binding, Compiled, Dialect, UpdateValues } from '../types.ts';

/**
 * Compiles the QueryBuilder AST (`QueryState`) into SQL + bindings, in one
 * specific dialect.
 *
 * See `docs/silos/02-grammar.md` for the normative specification.
 *
 * The base class implements dialect-independent assembly of clauses and
 * delegates the parts that vary (identifier quoting, parameter placeholders,
 * INSERT-with-returning, TRUNCATE shape) to abstract methods that subclasses
 * override.
 *
 * INVARIANT: every method is a pure function of its arguments. The Grammar
 * holds no mutable state.
 */
export abstract class Grammar {
  public abstract readonly dialect: Dialect;

  /** Open quote char for identifiers (e.g., `"` or `` ` ``). */
  protected abstract readonly openQuote: string;
  /** Close quote char for identifiers. Often equal to openQuote. */
  protected abstract readonly closeQuote: string;

  /* ─── identifier / placeholder ─────────────────────────────────── */

  public wrap(identifier: string): string {
    return wrapIdentifier(identifier, this.openQuote, this.closeQuote);
  }

  public wrapTable(table: string): string {
    return this.wrap(table);
  }

  public wrapColumn(column: string): string {
    return this.wrap(column);
  }

  public columnize(columns: readonly string[]): string {
    return columns.map((c) => this.wrap(c)).join(', ');
  }

  /** Render a positional placeholder for the binding at `index`. */
  public abstract parameter(index: number): string;

  /* ─── SELECT ───────────────────────────────────────────────────── */

  public compileSelect(state: QueryState): Compiled {
    if (state.from === undefined) {
      throw new GrammarUnsupportedError(this.dialect, 'select-without-from');
    }
    const ctx = new BindingContext(this);
    const parts: string[] = [];

    if (state.aggregate !== undefined) {
      parts.push(this.compileAggregate(state.aggregate));
    } else {
      parts.push(this.compileColumns(state.columns, state.distinct));
    }

    parts.push(this.compileFrom(state.from));
    parts.push(this.compileJoins(state.joins, ctx));
    parts.push(this.compileWheres(state.wheres, 'where', ctx));
    parts.push(this.compileGroups(state.groups));
    parts.push(this.compileWheres(state.havings, 'having', ctx));
    parts.push(this.compileOrders(state.orders));
    parts.push(this.compileLimit(state.limit));
    parts.push(this.compileOffset(state.offset));
    parts.push(this.compileLock(state.lock));

    const sql = parts.filter((p) => p.length > 0).join(' ');
    return { sql, bindings: ctx.collect() };
  }

  /* ─── EXISTS ───────────────────────────────────────────────────── */

  public compileExists(state: QueryState): Compiled {
    const inner = this.compileSelect({
      ...state,
      columns: [new Expression('1')],
      limit: 1,
    });
    return {
      sql: `select exists (${inner.sql}) as ${this.wrap('exists_')}`,
      bindings: inner.bindings,
    };
  }

  /* ─── INSERT ───────────────────────────────────────────────────── */

  public compileInsert(state: QueryState, rows: readonly AttributeMap[]): Compiled {
    if (state.from === undefined) {
      throw new GrammarUnsupportedError(this.dialect, 'insert-without-table');
    }
    if (rows.length === 0) {
      throw new GrammarUnsupportedError(this.dialect, 'insert-empty', 'rows array is empty');
    }
    // Union of keys, sorted for deterministic output
    const keySet = new Set<string>();
    for (const row of rows) {
      for (const key of Object.keys(row)) {
        keySet.add(key);
      }
    }
    const columns = [...keySet].sort();
    if (columns.length === 0) {
      throw new GrammarUnsupportedError(this.dialect, 'insert-no-columns');
    }

    const ctx = new BindingContext(this);
    const valueGroups: string[] = [];
    for (const row of rows) {
      const placeholders: string[] = [];
      for (const col of columns) {
        const value = Object.prototype.hasOwnProperty.call(row, col) ? (row[col] ?? null) : null;
        placeholders.push(ctx.bindValue(value));
      }
      valueGroups.push(`(${placeholders.join(', ')})`);
    }

    const sql =
      `insert into ${this.compileFromTable(state.from)} ` +
      `(${this.columnize(columns)}) values ${valueGroups.join(', ')}`;
    return { sql, bindings: ctx.collect() };
  }

  /**
   * INSERT and return the new auto-increment id.
   *
   * Default implementation is identical to `compileInsert` — drivers that
   * read the id post-execute (sqlite, mysql) need no SQL change. Postgres
   * overrides to append `returning <pk>`.
   */
  public compileInsertGetId(state: QueryState, row: AttributeMap, _primaryKey: string): Compiled {
    return this.compileInsert(state, [row]);
  }

  /* ─── UPDATE ───────────────────────────────────────────────────── */

  public compileUpdate(state: QueryState, values: UpdateValues): Compiled {
    if (state.from === undefined) {
      throw new GrammarUnsupportedError(this.dialect, 'update-without-table');
    }
    const cols = Object.keys(values).sort();
    if (cols.length === 0) {
      throw new GrammarUnsupportedError(this.dialect, 'update-empty', 'values is empty');
    }
    const ctx = new BindingContext(this);
    const setFragments: string[] = [];
    for (const col of cols) {
      const v = values[col];
      const rendered = this.renderValueOrExpression(v ?? null, ctx);
      setFragments.push(`${this.wrap(col)} = ${rendered}`);
    }
    const where = this.compileWheres(state.wheres, 'where', ctx);
    const sql =
      `update ${this.compileFromTable(state.from)} set ${setFragments.join(', ')}` +
      (where.length > 0 ? ` ${where}` : '');
    return { sql, bindings: ctx.collect() };
  }

  /* ─── DELETE ───────────────────────────────────────────────────── */

  public compileDelete(state: QueryState): Compiled {
    if (state.from === undefined) {
      throw new GrammarUnsupportedError(this.dialect, 'delete-without-table');
    }
    const ctx = new BindingContext(this);
    const where = this.compileWheres(state.wheres, 'where', ctx);
    const sql =
      `delete from ${this.compileFromTable(state.from)}` + (where.length > 0 ? ` ${where}` : '');
    return { sql, bindings: ctx.collect() };
  }

  /* ─── TRUNCATE ─────────────────────────────────────────────────── */

  public abstract compileTruncate(table: string): Compiled[];

  /* ─── clause helpers ───────────────────────────────────────────── */

  protected compileColumns(
    columns: readonly SelectExpression[] | undefined,
    distinct: boolean,
  ): string {
    const projection =
      columns === undefined || columns.length === 0
        ? '*'
        : columns.map((c) => this.renderColumnRef(c)).join(', ');
    return distinct ? `select distinct ${projection}` : `select ${projection}`;
  }

  protected compileAggregate(agg: AggregateClause): string {
    const cols = agg.columns.length === 0 ? ['*'] : agg.columns;
    const rendered = cols.map((c) => this.renderColumnRef(c)).join(', ');
    return `select ${agg.fn}(${rendered}) as ${this.wrap('aggregate')}`;
  }

  protected compileFrom(from: FromClause): string {
    return `from ${this.compileFromTable(from)}`;
  }

  protected compileFromTable(from: FromClause): string {
    const base = isExpression(from.table) ? from.table.sql : this.wrapTable(from.table);
    return from.alias === undefined ? base : `${base} as ${this.wrap(from.alias)}`;
  }

  protected compileJoins(joins: readonly JoinClauseNode[], ctx: BindingContext): string {
    if (joins.length === 0) return '';
    return joins
      .map((j) => {
        const tableRef = isExpression(j.table) ? j.table.sql : this.wrapTable(j.table);
        const aliased = j.alias === undefined ? tableRef : `${tableRef} as ${this.wrap(j.alias)}`;
        if (j.type === 'cross') {
          return `cross join ${aliased}`;
        }
        const ons = this.compileWheres(j.on, 'on', ctx);
        return `${j.type} join ${aliased} ${ons}`;
      })
      .join(' ');
  }

  protected compileWheres(
    wheres: readonly WhereNode[],
    keyword: 'where' | 'having' | 'on',
    ctx: BindingContext,
  ): string {
    if (wheres.length === 0) return '';
    const parts: string[] = [];
    for (const [i, w] of wheres.entries()) {
      const fragment = this.compileWhereNode(w, ctx);
      const not = w.not ? 'not ' : '';
      if (i === 0) {
        parts.push(not + fragment);
      } else {
        parts.push(`${w.boolean} ${not}${fragment}`);
      }
    }
    const conjunction = parts.join(' ');
    if (keyword === 'on') return `on ${conjunction}`;
    return `${keyword} ${conjunction}`;
  }

  protected compileWhereNode(w: WhereNode, ctx: BindingContext): string {
    switch (w.kind) {
      case 'basic': {
        const col = this.renderColumnRef(w.column);
        const value = this.renderValueOrExpression(w.value, ctx);
        return `${col} ${w.operator} ${value}`;
      }
      case 'in': {
        if (w.values.length === 0) {
          // `WHERE col IN ()` is invalid SQL; emit a tautological FALSE so a
          // zero-length set yields zero rows uniformly across dialects.
          return '0 = 1';
        }
        const placeholders = w.values.map((v) => ctx.bindValue(v)).join(', ');
        return `${this.renderColumnRef(w.column)} in (${placeholders})`;
      }
      case 'null': {
        return `${this.renderColumnRef(w.column)} is null`;
      }
      case 'between': {
        return (
          `${this.renderColumnRef(w.column)} between ` +
          `${ctx.bindValue(w.low)} and ${ctx.bindValue(w.high)}`
        );
      }
      case 'column': {
        return `${this.renderColumnRef(w.first)} ${w.operator} ` + this.renderColumnRef(w.second);
      }
      case 'nested': {
        const inner = this.compileWheres(w.state.wheres, 'where', ctx);
        const stripped = inner.startsWith('where ') ? inner.slice('where '.length) : inner;
        return `(${stripped})`;
      }
      case 'exists': {
        const inner = this.compileSelect(w.state);
        for (const b of inner.bindings) ctx.appendRaw(b);
        return `exists (${inner.sql})`;
      }
      case 'raw': {
        for (const b of w.bindings) ctx.appendRaw(b);
        return w.sql;
      }
      default: {
        // exhaustiveness check
        const _exhaustive: never = w;
        const kindRaw = (_exhaustive as { readonly kind?: unknown }).kind;
        const kindLabel = typeof kindRaw === 'string' ? kindRaw : '?';
        throw new GrammarUnsupportedError(
          this.dialect,
          'where-unsupported-kind',
          `unknown where kind: ${kindLabel}`,
        );
      }
    }
  }

  protected compileGroups(groups: readonly GroupByClause[]): string {
    if (groups.length === 0) return '';
    return `group by ${groups.map((g) => this.renderColumnRef(g)).join(', ')}`;
  }

  protected compileOrders(orders: readonly OrderClause[]): string {
    if (orders.length === 0) return '';
    return (
      'order by ' + orders.map((o) => `${this.renderColumnRef(o.column)} ${o.direction}`).join(', ')
    );
  }

  protected compileLimit(limit: number | undefined): string {
    return limit === undefined ? '' : `limit ${String(limit)}`;
  }

  protected compileOffset(offset: number | undefined): string {
    return offset === undefined ? '' : `offset ${String(offset)}`;
  }

  protected compileLock(lock: LockMode | undefined): string {
    if (lock === undefined) return '';
    if (lock === 'update') return 'for update';
    return 'for share';
  }

  /* ─── value / column rendering ─────────────────────────────────── */

  protected renderColumnRef(c: SelectExpression): string {
    if (typeof c === 'string') return this.wrap(c);
    if (isExpression(c)) return c.sql;
    throw new GrammarUnsupportedError(this.dialect, 'column-ref', 'unrenderable column reference');
  }

  protected renderValueOrExpression(value: Binding | Expression, ctx: BindingContext): string {
    if (isExpression(value)) {
      for (const b of value.bindings) ctx.appendRaw(b);
      return value.sql;
    }
    return ctx.bindValue(value);
  }
}

/* ─── BindingContext ─────────────────────────────────────────────── */

/**
 * Mutable accumulator used during a single `compile*` call. Hides the
 * placeholder-numbering logic from the rest of the grammar.
 */
class BindingContext {
  private readonly grammar: Grammar;
  private readonly values: Binding[] = [];

  public constructor(grammar: Grammar) {
    this.grammar = grammar;
  }

  /** Add a binding and return the placeholder string. */
  public bindValue(v: Binding): string {
    const placeholder = this.grammar.parameter(this.values.length);
    this.values.push(v);
    return placeholder;
  }

  /** Append a binding without producing a placeholder (used when the SQL is raw). */
  public appendRaw(v: Binding): void {
    this.values.push(v);
  }

  public collect(): readonly Binding[] {
    return this.values;
  }
}
