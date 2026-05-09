/**
 * Public type primitives shared across melloquent.
 *
 * These types form the boundary between melloquent and any database driver.
 * Drivers may accept richer types internally, but they MUST accept anything in
 * `Binding` and MUST return rows whose values are in `Binding`.
 */

/** Database dialect identifier. */
export type Dialect = 'sqlite' | 'postgres' | 'mysql' | 'mssql';

/**
 * A scalar value that can cross the driver boundary in either direction.
 *
 * Higher layers (Eloquent casts) may convert to/from richer types like
 * objects, enums, or custom value classes — but the wire format is this union.
 */
export type Binding = string | number | bigint | boolean | Date | Uint8Array | null;

/** A single row returned by a SELECT. */
export type Row = Readonly<Record<string, Binding>>;

/** A mutable attribute bag used when building/updating models. */
export type AttributeMap = Record<string, Binding>;

/**
 * Values accepted by `update` / `compileUpdate`. Wider than `AttributeMap`
 * so callers can splice in raw expressions (e.g., `increment('votes')`
 * compiles to `set votes = votes + ?`).
 */

export type UpdateValues = Record<
  string,
  Binding | { readonly sql: string; readonly bindings: readonly Binding[] }
>;

/** A compiled SQL statement plus its positional bindings. */
export interface Compiled {
  readonly sql: string;
  readonly bindings: readonly Binding[];
}

/**
 * Direction of a sort clause.
 *
 * Lower-cased to match the on-the-wire SQL keyword the grammar emits.
 */
export type SortDirection = 'asc' | 'desc';

/** Boolean conjunction between two adjacent where/having clauses. */
export type BooleanOp = 'and' | 'or';

/** Comparison operator for a basic where clause. */
export type ComparisonOperator =
  | '='
  | '!='
  | '<>'
  | '<'
  | '<='
  | '>'
  | '>='
  | 'like'
  | 'not like'
  | 'ilike'
  | 'not ilike';

/** A constructor type for a Model subclass — used by relation thunks. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ModelClass<T = any> = new (...args: never[]) => T;

/**
 * A "thunk" returning a model class — used to break circular import cycles
 * when defining relations between two models that reference each other.
 *
 * Convention: `() => User` rather than passing `User` directly.
 */
export type ModelClassThunk<T> = () => ModelClass<T>;
