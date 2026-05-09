import type { Binding, BooleanOp, ComparisonOperator, SortDirection } from '../types.ts';
import type { Expression } from './Expression.ts';

/**
 * AST for the query builder.
 *
 * The QueryBuilder is fluent, but underneath it is an immutable record of
 * clauses (`QueryState`). Each `where()` call clones the receiver's state and
 * returns a new builder with the clone — making queries trivially safe to
 * pass around, share, and reason about.
 *
 * The grammar consumes a `QueryState` and produces SQL. The grammar is the
 * only consumer of these types outside the query package; everywhere else,
 * use the QueryBuilder methods.
 */

/* ─── selectable expressions ─────────────────────────────────────── */

export type SelectExpression = string | Expression;

/* ─── from clause ────────────────────────────────────────────────── */

export interface FromClause {
  readonly table: string | Expression;
  readonly alias?: string;
}

/* ─── where clauses (discriminated union) ────────────────────────── */

export type WhereNode =
  | WhereBasic
  | WhereIn
  | WhereNull
  | WhereBetween
  | WhereColumn
  | WhereNested
  | WhereExists
  | WhereRaw;

interface WhereBase {
  readonly boolean: BooleanOp;
  readonly not: boolean;
}

export interface WhereBasic extends WhereBase {
  readonly kind: 'basic';
  readonly column: string | Expression;
  readonly operator: ComparisonOperator;
  readonly value: Binding | Expression;
}

export interface WhereIn extends WhereBase {
  readonly kind: 'in';
  readonly column: string | Expression;
  readonly values: readonly Binding[];
}

export interface WhereNull extends WhereBase {
  readonly kind: 'null';
  readonly column: string | Expression;
}

export interface WhereBetween extends WhereBase {
  readonly kind: 'between';
  readonly column: string | Expression;
  readonly low: Binding;
  readonly high: Binding;
}

export interface WhereColumn extends WhereBase {
  readonly kind: 'column';
  readonly first: string | Expression;
  readonly operator: ComparisonOperator;
  readonly second: string | Expression;
}

export interface WhereNested extends WhereBase {
  readonly kind: 'nested';
  readonly state: QueryState;
}

export interface WhereExists extends WhereBase {
  readonly kind: 'exists';
  readonly state: QueryState;
}

export interface WhereRaw extends WhereBase {
  readonly kind: 'raw';
  readonly sql: string;
  readonly bindings: readonly Binding[];
}

/* ─── join clause ────────────────────────────────────────────────── */

export type JoinType = 'inner' | 'left' | 'right' | 'cross';

export interface JoinClauseNode {
  readonly type: JoinType;
  readonly table: string | Expression;
  readonly alias?: string;
  /**
   * The ON conditions. Same shape as where clauses to keep the grammar's job
   * uniform; `column`-typed wheres are most common here.
   */
  readonly on: readonly WhereNode[];
}

/* ─── order / group ──────────────────────────────────────────────── */

export interface OrderClause {
  readonly column: string | Expression;
  readonly direction: SortDirection;
}

export type GroupByClause = string | Expression;

/* ─── having (alias of where) ────────────────────────────────────── */

export type HavingNode = WhereNode;

/* ─── aggregate ──────────────────────────────────────────────────── */

export interface AggregateClause {
  readonly fn: 'count' | 'sum' | 'avg' | 'min' | 'max';
  readonly columns: readonly (string | Expression)[];
}

/* ─── lock ───────────────────────────────────────────────────────── */

export type LockMode = 'share' | 'update';

/* ─── full state ─────────────────────────────────────────────────── */

export interface QueryState {
  readonly distinct: boolean;
  readonly columns: readonly SelectExpression[] | undefined;
  readonly aggregate: AggregateClause | undefined;
  readonly from: FromClause | undefined;
  readonly joins: readonly JoinClauseNode[];
  readonly wheres: readonly WhereNode[];
  readonly groups: readonly GroupByClause[];
  readonly havings: readonly HavingNode[];
  readonly orders: readonly OrderClause[];
  readonly limit: number | undefined;
  readonly offset: number | undefined;
  readonly lock: LockMode | undefined;
}

/** The empty state — every QueryBuilder starts as a clone of this. */
export const initialState: QueryState = Object.freeze({
  distinct: false,
  columns: undefined,
  aggregate: undefined,
  from: undefined,
  joins: Object.freeze([]),
  wheres: Object.freeze([]),
  groups: Object.freeze([]),
  havings: Object.freeze([]),
  orders: Object.freeze([]),
  limit: undefined,
  offset: undefined,
  lock: undefined,
});
