import type { Binding } from '../types.ts';

/**
 * An opaque, raw SQL fragment. Rendered by the grammar verbatim, with its
 * own bindings spliced in at the position the expression appears.
 *
 * Use sparingly: every Expression is a hole in the type system. Prefer
 * fluent builder methods whenever they cover the case.
 *
 * Created via the {@link raw} helper so callers don't depend on the class.
 */
export class Expression {
  public readonly sql: string;
  public readonly bindings: readonly Binding[];

  /** @internal */
  public constructor(sql: string, bindings: readonly Binding[] = []) {
    this.sql = sql;
    this.bindings = bindings;
  }
}

/**
 * Build a raw SQL expression. Bindings, if any, are positional and align with
 * `?` placeholders in the SQL string (the grammar will rewrite to dialect
 * placeholders during compilation).
 *
 * @example
 *   raw('lower(?)', [name])
 *   raw('count(*) as total')
 */
export function raw(sql: string, bindings: readonly Binding[] = []): Expression {
  return new Expression(sql, bindings);
}

/** Type guard. */
export function isExpression(v: unknown): v is Expression {
  return v instanceof Expression;
}
