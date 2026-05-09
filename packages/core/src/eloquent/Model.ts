import { Manager } from '../connection/Manager.ts';
import { MassAssignmentError, ModelNotFoundError } from '../errors.ts';

import { type CastType, castFromDb, castToDb } from './attributes/casts.ts';
import { diffAttributes } from './attributes/dirty.ts';
import { Builder } from './Builder.ts';

import type { Connection } from '../connection/Connection.ts';
import type { AttributeMap, Binding, Row } from '../types.ts';

/**
 * The base ActiveRecord model.
 *
 * Subclass and configure via static fields:
 *
 * ```ts
 * class User extends Model {
 *   static override table = 'users';
 *   static override fillable = ['name', 'email'] as const;
 *   static override casts = { is_active: 'boolean' } as const;
 * }
 * ```
 *
 * The static fields are read by every operation, so subclasses do not need
 * to wire anything up. JavaScript class semantics give us late binding via
 * `this.constructor` — when a method on `Model` reads `(this.constructor as
 * typeof Model).table`, it picks up the subclass's value.
 *
 * Phase 1 surface (this file):
 *   - hydrate() / fill() / setAttribute() / getAttribute()
 *   - save() / delete() / fresh() / refresh() / replicate()
 *   - static query() / find() / findOrFail() / first() / firstOrFail()
 *   - static all() / static create()
 *   - static where(...) / orderBy(...) etc — proxies onto a fresh Builder
 *
 * Relationships, scopes, events, and soft-deletes ship in later phases but
 * the static-field surface is forward-compatible.
 */
export class Model {
  /* ─── static configuration (override in subclasses) ───────────── */

  /** Table name. Required. */
  public static readonly table: string = '';

  /** Primary key column. */
  public static readonly primaryKey: string = 'id';

  /**
   * Whether the primary key is auto-incrementing on the database side.
   * Models with `incrementing: false` MUST set the PK before calling save().
   */
  public static readonly incrementing: boolean = true;

  /** Whether `created_at` / `updated_at` columns are auto-managed. */
  public static readonly timestamps: boolean = true;

  /** Customize timestamp column names. */
  public static readonly createdAtColumn: string = 'created_at';
  public static readonly updatedAtColumn: string = 'updated_at';

  /**
   * Connection name to use for this model. `undefined` means use the
   * Manager's default.
   */
  public static readonly connectionName: string | undefined = undefined;

  /** White-listed mass-assignable columns. Empty array = nothing fillable. */
  public static readonly fillable: readonly string[] = [];

  /**
   * Black-listed columns that are NEVER mass-assignable. Mutually exclusive
   * with `fillable` — if both are non-empty, fillable wins.
   */
  public static readonly guarded: readonly string[] = ['*'];

  /** Attribute casts. */
  public static readonly casts: Readonly<Record<string, CastType>> = {};

  /** Whether `fill()` should throw on attributes that are not fillable. */
  public static readonly strictFill: boolean = false;

  /* ─── instance state ──────────────────────────────────────────── */

  /** @internal */
  protected attributes: AttributeMap = {};

  /** @internal */
  protected original: AttributeMap = {};

  /** Whether this instance was loaded from the database (vs. newly constructed). */
  public exists = false;

  public constructor(initial: Readonly<Record<string, unknown>> = {}) {
    if (Object.keys(initial).length > 0) {
      this.fill(initial);
    }
  }

  /* ─── attribute access ────────────────────────────────────────── */

  /**
   * Get a single attribute, applying its cast.
   *
   * The `T` type parameter is caller-supplied to avoid `as Type` at call
   * sites — there is no runtime narrowing. The lint rule that flags single-
   * use type parameters is disabled here deliberately.
   */
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
  public getAttribute<T = unknown>(name: string): T {
    const raw = this.attributes[name];
    if (raw === undefined) return null as unknown as T;
    const ctor = this.modelCtor();
    const cast = ctor.casts[name];
    if (cast === undefined) return raw as unknown as T;
    return castFromDb(cast, raw, ctor.name, name) as T;
  }

  /** Set a single attribute, applying its cast on the way in. */
  public setAttribute(name: string, value: unknown): this {
    const ctor = this.modelCtor();
    const cast = ctor.casts[name];
    this.attributes[name] =
      cast === undefined ? (value as Binding) : castToDb(cast, value, ctor.name, name);
    return this;
  }

  /** Bulk-set attributes, respecting `fillable`/`guarded`. */
  public fill(values: Readonly<Record<string, unknown>>): this {
    const ctor = this.modelCtor();
    for (const [key, value] of Object.entries(values)) {
      if (ctor.isFillable(key)) {
        this.setAttribute(key, value);
      } else if (ctor.strictFill) {
        throw new MassAssignmentError(ctor.name, key);
      }
    }
    return this;
  }

  /**
   * Force-fill bypasses fillable/guarded checks. Use only for trusted input
   * (e.g., hydration from the database).
   */
  public forceFill(values: Readonly<Record<string, unknown>>): this {
    for (const [key, value] of Object.entries(values)) {
      this.setAttribute(key, value);
    }
    return this;
  }

  /** Get the primary key value, or null if unset. */
  public getKey(): Binding {
    const ctor = this.modelCtor();
    return this.attributes[ctor.primaryKey] ?? null;
  }

  /** All attributes as a plain object (cast values). */
  public toObject(): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(this.attributes)) {
      out[key] = this.getAttribute(key);
    }
    return out;
  }

  /** JSON serialization. */
  public toJSON(): Record<string, unknown> {
    return this.toObject();
  }

  /* ─── persistence ─────────────────────────────────────────────── */

  /** Save (insert or update). Returns `this` for chaining. */
  public async save(): Promise<this> {
    return this.exists ? this.performUpdate() : this.performInsert();
  }

  /** Delete this row from the database. Returns affected count (0 or 1). */
  public async delete(): Promise<number> {
    const ctor = this.modelCtor();
    const key = this.getKey();
    if (key === null) {
      throw new Error(`Cannot delete a [${ctor.name}] without a primary key.`);
    }
    const affected = await this.newQuery().where(ctor.primaryKey, '=', key).delete();
    this.exists = false;
    return affected;
  }

  /** Re-fetch this model from the database as a new instance. */
  public async fresh(): Promise<this | null> {
    const ctor = this.modelCtor();
    const key = this.getKey();
    if (key === null) return null;
    return this.newQuery().where(ctor.primaryKey, '=', key).first();
  }

  /** Replace this instance's attributes with a fresh database read. */
  public async refresh(): Promise<this> {
    const ctor = this.modelCtor();
    const fresh = await this.fresh();
    if (fresh === null) {
      throw new ModelNotFoundError(ctor.name, [this.getKey()]);
    }
    // `fresh` is the same class as `this`, so the protected attribute slots
    // align — we copy via a typed reflection helper to avoid widening the
    // `attributes`/`original` access modifier.
    const source = fresh as unknown as {
      readonly attributes: AttributeMap;
      readonly original: AttributeMap;
    };
    this.attributes = { ...source.attributes };
    this.original = { ...source.original };
    return this;
  }

  /** Make a fresh, unsaved copy of this model with optional attribute exclusions. */
  public replicate(except: readonly string[] = []): this {
    const ctor = this.modelCtor();
    const exclude = new Set([
      ctor.primaryKey,
      ctor.createdAtColumn,
      ctor.updatedAtColumn,
      ...except,
    ]);
    const fresh = new ctor() as unknown as this;
    const target = fresh as unknown as { attributes: AttributeMap; exists: boolean };
    for (const [k, v] of Object.entries(this.attributes)) {
      if (!exclude.has(k)) target.attributes[k] = v;
    }
    target.exists = false;
    return fresh;
  }

  /* ─── builders ────────────────────────────────────────────────── */

  /**
   * A model-aware Builder for this instance's class. Used internally;
   * external callers usually go through `Model.query()` / `Model.where(...)`.
   */
  public newQuery(): Builder<this> {
    const ctor = this.modelCtor();
    const conn = ctor.resolveConnection();
    return new Builder<this>(conn, ctor as unknown as typeof Model & (new () => this)).from(
      ctor.table,
    );
  }

  /* ─── static API ──────────────────────────────────────────────── */

  /** Build a fresh, unscoped query for this model. */
  public static query<T extends Model>(this: ModelStatic<T>): Builder<T> {
    const conn = this.resolveConnection();
    return new Builder<T>(conn, this).from(this.table);
  }

  public static async find<T extends Model>(this: ModelStatic<T>, id: Binding): Promise<T | null> {
    return this.query().where(this.primaryKey, '=', id).first();
  }

  public static async findOrFail<T extends Model>(this: ModelStatic<T>, id: Binding): Promise<T> {
    const found = await this.find(id);
    if (found === null) throw new ModelNotFoundError(this.name, [id]);
    return found;
  }

  public static async first<T extends Model>(this: ModelStatic<T>): Promise<T | null> {
    return this.query().first();
  }

  public static async firstOrFail<T extends Model>(this: ModelStatic<T>): Promise<T> {
    return this.query().firstOrFail();
  }

  public static async all<T extends Model>(this: ModelStatic<T>): Promise<T[]> {
    return this.query().get();
  }

  public static async create<T extends Model>(
    this: ModelStatic<T>,
    attributes: Readonly<Record<string, unknown>>,
  ): Promise<T> {
    const instance = new this();
    instance.fill(attributes);
    await instance.save();
    return instance;
  }

  /** @internal — hydrate a new instance from a database row. */
  public static hydrate<T extends Model>(this: ModelStatic<T>, row: Row): T {
    const instance = new this();
    instance.attributes = { ...row };
    instance.original = { ...row };
    instance.exists = true;
    return instance;
  }

  /** @internal — hydrate an array of rows. */
  public static hydrateMany<T extends Model>(this: ModelStatic<T>, rows: readonly Row[]): T[] {
    return rows.map((r) => this.hydrate(r));
  }

  /** @internal */
  public static isFillable(attribute: string): boolean {
    if (this.fillable.length > 0) return this.fillable.includes(attribute);
    if (this.guarded.includes('*')) return false;
    return !this.guarded.includes(attribute);
  }

  /** @internal — resolve the connection for this model. */
  public static resolveConnection(): Connection {
    return Manager.global().connection(this.connectionName);
  }

  /* ─── internal helpers ────────────────────────────────────────── */

  protected modelCtor(): typeof Model {
    return this.constructor as typeof Model;
  }

  protected async performInsert(): Promise<this> {
    const ctor = this.modelCtor();
    if (ctor.timestamps) {
      const now = new Date();
      const created = this.attributes[ctor.createdAtColumn];
      if (created === undefined) this.attributes[ctor.createdAtColumn] = now;
      this.attributes[ctor.updatedAtColumn] = now;
    }
    const builder = this.newQuery();
    if (ctor.incrementing) {
      const id = await builder.insertGetId(this.attributes, ctor.primaryKey);
      this.attributes[ctor.primaryKey] = id;
    } else {
      await builder.insert(this.attributes);
    }
    this.original = { ...this.attributes };
    this.exists = true;
    return this;
  }

  protected async performUpdate(): Promise<this> {
    const ctor = this.modelCtor();
    const dirty = diffAttributes(this.original, this.attributes);
    if (Object.keys(dirty).length === 0) return this;

    if (ctor.timestamps) {
      const now = new Date();
      dirty[ctor.updatedAtColumn] = now;
      this.attributes[ctor.updatedAtColumn] = now;
    }

    const key = this.getKey();
    if (key === null) {
      throw new Error(`Cannot update a [${ctor.name}] without a primary key.`);
    }
    await this.newQuery().where(ctor.primaryKey, '=', key).update(dirty);
    this.original = { ...this.attributes };
    return this;
  }
}

/**
 * The static side of a Model subclass — used for typing methods that take
 * `this: typeof Model` so `Model.find(...)` returns the subclass's instance
 * type.
 */
export type ModelStatic<T extends Model = Model> = (new () => T) & typeof Model;
