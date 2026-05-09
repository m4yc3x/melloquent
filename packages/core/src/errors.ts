/**
 * Error hierarchy for melloquent.
 *
 * All errors thrown by melloquent extend `MelloquentError`, so consumers can
 * `catch (e) { if (e instanceof MelloquentError) ... }` without depending on
 * a specific subclass.
 *
 * Each error class has a stable `name` (set in the constructor) so log
 * scrapers and test assertions don't depend on `instanceof` reaching across
 * package boundaries / dual realms.
 */

export class MelloquentError extends Error {
  public override readonly name: string = 'MelloquentError';

  public constructor(message: string, options?: { readonly cause?: unknown }) {
    super(message, options as ErrorOptions | undefined);
  }
}

/** Thrown by `findOrFail` / `firstOrFail` when no row matches. */
export class ModelNotFoundError extends MelloquentError {
  public override readonly name = 'ModelNotFoundError';
  public readonly model: string;
  public readonly ids: readonly unknown[];

  public constructor(model: string, ids: readonly unknown[] = []) {
    super(
      ids.length === 0
        ? `No query results for model [${model}].`
        : `No query results for model [${model}] [${ids.join(', ')}].`,
    );
    this.model = model;
    this.ids = ids;
  }
}

/** Thrown when the user accesses a relation that has not been loaded. */
export class RelationNotLoadedError extends MelloquentError {
  public override readonly name = 'RelationNotLoadedError';

  public constructor(model: string, relation: string) {
    super(
      `Relation [${relation}] on model [${model}] is not loaded. Use ` +
        `\`${model}.with('${relation}')\` or \`instance.load('${relation}')\` first.`,
    );
  }
}

/** Thrown when `fill`/`create` is called with attributes outside the fillable list. */
export class MassAssignmentError extends MelloquentError {
  public override readonly name = 'MassAssignmentError';

  public constructor(model: string, attribute: string) {
    super(`Add [${attribute}] to fillable property to allow mass assignment on [${model}].`);
  }
}

/** Thrown by the grammar when it encounters an AST node it does not know. */
export class GrammarUnsupportedError extends MelloquentError {
  public override readonly name = 'GrammarUnsupportedError';
  public readonly dialect: string;
  public readonly construct: string;

  public constructor(dialect: string, construct: string, detail?: string) {
    super(
      `Grammar [${dialect}] does not support [${construct}]${detail !== undefined ? `: ${detail}` : ''}.`,
    );
    this.dialect = dialect;
    this.construct = construct;
  }
}

/** Thrown by a driver if a method is invoked after `release()`. */
export class ConnectionClosedError extends MelloquentError {
  public override readonly name = 'ConnectionClosedError';

  public constructor() {
    super('The driver connection has been released and cannot be used.');
  }
}

/** Thrown by a driver when binding count does not match placeholder count. */
export class BindingArityError extends MelloquentError {
  public override readonly name = 'BindingArityError';

  public constructor(expected: number, actual: number) {
    super(`Expected ${String(expected)} bindings, received ${String(actual)}.`);
  }
}

/**
 * Thrown when a connection is requested by name but the Manager has no such
 * connection configured.
 */
export class ConnectionNotConfiguredError extends MelloquentError {
  public override readonly name = 'ConnectionNotConfiguredError';

  public constructor(name: string) {
    super(`Database connection [${name}] is not configured.`);
  }
}

/** Thrown when an attribute cast cannot convert a database value. */
export class CastError extends MelloquentError {
  public override readonly name = 'CastError';

  public constructor(model: string, attribute: string, kind: string, detail: string) {
    super(`Cannot cast [${model}].${attribute} as ${kind}: ${detail}.`);
  }
}

/** Thrown by Model.save when the model has no dirty attributes and no PK. */
export class NoSuchAttributeError extends MelloquentError {
  public override readonly name = 'NoSuchAttributeError';

  public constructor(model: string, attribute: string) {
    super(`Attribute [${attribute}] is not defined on [${model}].`);
  }
}
