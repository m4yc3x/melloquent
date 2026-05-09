/**
 * @melloquent/core — public surface.
 *
 * Driver packages (`@melloquent/sqlite`, etc.) export a tiny factory function
 * that returns a `ConnectionFactory`; configure them via the Manager:
 *
 * ```ts
 * import { Manager, Model } from '@melloquent/core';
 * import { sqlite } from '@melloquent/sqlite';
 *
 * new Manager({
 *   default: 'main',
 *   connections: { main: sqlite({ filename: 'app.sqlite' }) },
 * }).boot();
 *
 * class User extends Model {
 *   static override table = 'users';
 *   static override fillable = ['name', 'email'] as const;
 * }
 *
 * const u = await User.find(1);
 * ```
 */

// Connection / Manager
export {
  Connection,
  type ConnectionEvents,
  type ConnectionFactory,
  EventBus,
  Manager,
  type ManagerConfig,
  type QueryExecutedEvent,
  type TransactionEvent,
} from './connection/index.ts';

// Driver interface (consumed by driver packages)
export { type Driver, type DriverConfig, type DriverConnection } from './drivers/index.ts';

// Grammar
export {
  Grammar,
  placeholderAtP,
  placeholderDollar,
  placeholderQuestion,
  wrapIdentifier,
  wrapSegment,
} from './grammar/index.ts';

// Query builder
export {
  type AggregateClause,
  builder,
  Expression,
  type FromClause,
  isExpression,
  type JoinClauseNode,
  type JoinType,
  JoinBuilder,
  type LockMode,
  type OrderClause,
  QueryBuilder,
  type QueryState,
  raw,
  type SelectExpression,
  type WhereNode,
} from './query/index.ts';

// Eloquent
export {
  Builder,
  type CastType,
  Collection,
  Model,
  type ModelStatic,
  castFromDb,
  castToDb,
} from './eloquent/index.ts';

// Public types
export type {
  AttributeMap,
  Binding,
  BooleanOp,
  ComparisonOperator,
  Compiled,
  Dialect,
  ModelClass,
  ModelClassThunk,
  Row,
  SortDirection,
  UpdateValues,
} from './types.ts';

// Errors
export {
  BindingArityError,
  CastError,
  ConnectionClosedError,
  ConnectionNotConfiguredError,
  GrammarUnsupportedError,
  MassAssignmentError,
  MelloquentError,
  ModelNotFoundError,
  NoSuchAttributeError,
  RelationNotLoadedError,
} from './errors.ts';
