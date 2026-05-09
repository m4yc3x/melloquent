# Silo: Model Attributes (06)

## 1. Purpose

The Model layer is ActiveRecord: a class instance both _is_ a database row and knows how to _save_ itself. This silo specifies how attributes are declared, hydrated from the database, mutated by user code, and serialised back. Casts (`07-model-casts`), events (`08-model-events`), and relationships (silos 09–13) build on top.

## 2. Inputs & Outputs

```ts
class Model {
  // Static configuration (override in subclass)
  static table: string; // required
  static primaryKey: string = 'id';
  static incrementing: boolean = true;
  static timestamps: boolean = true;
  static createdAtColumn: string = 'created_at';
  static updatedAtColumn: string = 'updated_at';
  static connectionName: string | undefined;
  static fillable: ReadonlyArray<string> = [];
  static guarded: ReadonlyArray<string> = ['*'];
  static casts: Record<string, CastType> = {};
  static strictFill: boolean = false;

  // Instance state
  protected attributes: AttributeMap;
  protected original: AttributeMap;
  exists: boolean;

  // Lifecycle
  constructor(initial?: Record<string, unknown>);

  // Attribute access
  getAttribute<T>(name: string): T;
  setAttribute(name: string, value: unknown): this;
  fill(values): this;
  forceFill(values): this;
  getKey(): Binding;
  toObject(): Record<string, unknown>;
  toJSON(): Record<string, unknown>;

  // Persistence
  save(): Promise<this>;
  delete(): Promise<number>;
  fresh(): Promise<this | null>;
  refresh(): Promise<this>;
  replicate(except?: string[]): this;

  // Static query API
  static query<T>(this: ModelStatic<T>): Builder<T>;
  static find<T>(this, id): Promise<T | null>;
  static findOrFail<T>(this, id): Promise<T>;
  static first<T>(this): Promise<T | null>;
  static firstOrFail<T>(this): Promise<T>;
  static all<T>(this): Promise<T[]>;
  static create<T>(this, attrs): Promise<T>;

  // @internal hydration
  static hydrate<T>(this, row): T;
  static hydrateMany<T>(this, rows): T[];
  static isFillable(attribute): boolean;
}
```

## 3. Invariants

- **INV-MOD-1:** A Model subclass MUST set `static table`. The empty default is a deliberate compile-time bait: queries using it will fail at the grammar layer with "select-without-from" rather than silently target some other table.
- **INV-MOD-2:** `attributes` always holds _database-shape_ values (i.e., the cast's "to-DB" representation). `getAttribute` applies the "from-DB" cast on the way out; `setAttribute` applies the "to-DB" cast on the way in.
- **INV-MOD-3:** `original` is updated on (a) hydration from DB, (b) successful insert, (c) successful update, (d) `refresh()`. Anywhere else, `original` MUST equal the last persisted state.
- **INV-MOD-4:** `save()` on a non-existing model performs an INSERT and assigns the returned id (when `incrementing === true`). On an existing model it performs an UPDATE of the dirty subset only, computed by `diffAttributes(original, attributes)`.
- **INV-MOD-5:** `save()` on an existing model with no dirty attributes performs no SQL and returns `this`.
- **INV-MOD-6:** `fillable` and `guarded` interact: if `fillable.length > 0`, only fillable keys may be mass-assigned. Otherwise, if `guarded.includes('*')` (the default), nothing may be mass-assigned. Otherwise, anything not in `guarded` may be.
- **INV-MOD-7:** When `timestamps === true`, INSERT sets both `created_at` and `updated_at` to the same `Date.now()`; UPDATE sets only `updated_at`. The columns are `createdAtColumn` / `updatedAtColumn`.
- **INV-MOD-8:** `forceFill` bypasses `fillable`/`guarded`; `fill` enforces them. `strictFill === true` makes `fill` throw `MassAssignmentError` on non-fillable keys; otherwise it silently drops them (Eloquent default).
- **INV-MOD-9:** `replicate()` returns a fresh, unsaved copy with primary key, `created_at`, `updated_at`, and any `except` columns omitted.
- **INV-MOD-10:** `Model.find(undefined as any)` is _not_ a special case — the underlying QueryBuilder will issue `where pk = ?` with a bound `null`. No row matches; `find` returns `null`.

## 4. Algorithm / Behavior

### `save()`

```
if !exists:
  if timestamps:
    if attributes[createdAtColumn] is undefined: attributes[createdAtColumn] ← now
    attributes[updatedAtColumn] ← now
  if incrementing:
    id ← builder.insertGetId(attributes, primaryKey)
    attributes[primaryKey] ← id
  else:
    builder.insert(attributes)
  original ← {...attributes}
  exists ← true
else:
  dirty ← diffAttributes(original, attributes)
  if dirty is empty: return this
  if timestamps: dirty[updatedAtColumn] ← now; attributes[updatedAtColumn] ← now
  builder.where(primaryKey, '=', getKey()).update(dirty)
  original ← {...attributes}
return this
```

### `fill(values)`

```
for each [key, value] in values:
  if isFillable(key): setAttribute(key, value)
  elif strictFill: throw MassAssignmentError
  else: skip
```

### `isFillable(attribute)` (static)

```
if fillable not empty: return fillable includes attribute
if guarded includes '*': return false
return guarded does not include attribute
```

### `hydrate(row)` / `hydrateMany(rows)`

```
instance ← new this()
instance.attributes ← {...row}      // raw DB values
instance.original   ← {...row}
instance.exists ← true
return instance
```

## 5. Edge Cases

| #         | Trigger                                                              | Expected behaviour                                                       | Fixture                     |
| --------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------ | --------------------------- |
| EC-MOD-01 | `save()` on new model with `incrementing === false` and no PK        | Throws (driver insert id is undefined).                                  | `model.save.no_pk`          |
| EC-MOD-02 | `save()` on existing model with no changes                           | No SQL executed; returns `this`.                                         | `model.save.no_dirty`       |
| EC-MOD-03 | `fill()` with non-fillable key, `strictFill === false`               | Silently dropped; row unaffected.                                        | `model.fill.silent_drop`    |
| EC-MOD-04 | `fill()` with non-fillable key, `strictFill === true`                | Throws `MassAssignmentError`.                                            | `model.fill.strict_throws`  |
| EC-MOD-05 | `find(missing_id)`                                                   | Returns `null`.                                                          | `model.find.missing`        |
| EC-MOD-06 | `findOrFail(missing_id)`                                             | Throws `ModelNotFoundError(modelName, [id])`.                            | `model.find.or_fail_throws` |
| EC-MOD-07 | `delete()` on a model without a PK                                   | Throws.                                                                  | `model.delete.no_pk`        |
| EC-MOD-08 | `replicate()`                                                        | Fresh instance, `exists === false`, PK + timestamps cleared.             | `model.replicate.basic`     |
| EC-MOD-09 | `setAttribute('foo', new Date(...))` with `casts.foo === 'datetime'` | Value stored as a Date in `attributes`; `getAttribute` returns the Date. | `model.cast.datetime`       |
| EC-MOD-10 | `toJSON()`                                                           | Equivalent to `toObject()` — applies all casts.                          | `model.serialize.toJSON`    |

## 6. Dependencies

- `01-connection`
- `03-query-builder`

Casts are currently implemented inside this silo. They will graduate to a dedicated silo (07 — Model Casts) once events, observers, and a richer cast registry land in Phase 4.

## 7. SQL Mapping

Not directly — Model.save() compiles via the QueryBuilder + Grammar. See those silos.

## 8. Fixtures

`docs/fixtures/scenarios/model/*.json` plus integration scenarios that require a live DB (`docs/fixtures/scenarios/model-integration/*.json`).

## 9. Conformance Checklist

- `model.save.insert_assigns_id`
- `model.save.update_dirty_only`
- `model.save.no_dirty`
- `model.save.no_pk`
- `model.fill.silent_drop`
- `model.fill.strict_throws`
- `model.find.missing`
- `model.find.or_fail_throws`
- `model.delete.basic`
- `model.delete.no_pk`
- `model.replicate.basic`
- `model.cast.datetime`
- `model.serialize.toJSON`

## 10. Port Notes

- ActiveRecord-style late binding (`this.constructor as typeof Model`) translates to `type(self)` in Python, `self.__class__` patterns, etc. In Go and Rust, prefer a generic over a base class — fold the static configuration into a per-model `ModelMeta` value.
- The diff algorithm uses `Object.is` for primitives plus deep equality for `Date` and `Uint8Array`. JSON-cast columns are compared by reference; mutating a JSON object in place won't be picked up as dirty. This is the same gotcha as Eloquent — document loudly in the user guide, don't try to fix it with deep cloning.
- Timestamp handling stores `Date` _objects_, leaving formatting to the driver. SQLite stores them as ISO-8601 strings; Postgres stores them as `TIMESTAMP WITH TIME ZONE`. The Model layer never sees a string.
