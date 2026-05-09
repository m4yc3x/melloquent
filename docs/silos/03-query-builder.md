# Silo: Query Builder (03)

## 1. Purpose

The fluent, immutable AST builder for SQL `SELECT` / `INSERT` / `UPDATE` / `DELETE`. Every chain method returns a new builder whose state derives from the receiver's state, so queries are safe to share, branch, and pass across modules. Compilation to dialect SQL is the Grammar's job; this silo only specifies the AST shape and the chain semantics.

## 2. Inputs & Outputs

The public surface, grouped by category:

```ts
class QueryBuilder {
  // construction
  from(table: string | Expression, alias?: string): QueryBuilder;
  table(table: string, alias?: string): QueryBuilder;

  // select
  select(...cols: Array<string | Expression>): QueryBuilder;
  addSelect(...cols): QueryBuilder;
  selectRaw(sql: string, bindings?: Binding[]): QueryBuilder;
  distinct(): QueryBuilder;

  // where (and:and+not negation flag, plus orWhere variant for or)
  where(col, value): QueryBuilder;
  where(col, op, value): QueryBuilder;
  where(callback: (q) => void): QueryBuilder;        // nested
  orWhere(...): QueryBuilder;
  whereNot(...): QueryBuilder;
  whereIn(col, values): QueryBuilder;
  whereNotIn(col, values): QueryBuilder;
  orWhereIn(...): QueryBuilder;
  whereNull(col): QueryBuilder;
  whereNotNull(col): QueryBuilder;
  orWhereNull(col): QueryBuilder;
  whereBetween(col, [low, high]): QueryBuilder;
  whereNotBetween(...): QueryBuilder;
  whereColumn(c1, op, c2): QueryBuilder;
  whereExists(callback): QueryBuilder;
  whereRaw(sql, bindings?): QueryBuilder;

  // joins
  join(table, first, op, second): QueryBuilder;
  join(table, callback: (j: JoinBuilder) => void): QueryBuilder;
  leftJoin / rightJoin / crossJoin

  // grouping / having
  groupBy(...cols): QueryBuilder;
  having(col, op, value): QueryBuilder;

  // ordering / paging
  orderBy(col, dir = 'asc'): QueryBuilder;
  orderByDesc(col): QueryBuilder;
  latest(col = 'created_at'): QueryBuilder;
  oldest(col = 'created_at'): QueryBuilder;
  limit(n) / take(n);
  offset(n) / skip(n);
  forPage(page, perPage): QueryBuilder;

  // locking
  lockForUpdate / sharedLock

  // conditional
  when<T>(value, truthy, falsy?): QueryBuilder;

  // execution (require a Connection)
  toSql(): { sql: string; bindings: Binding[] };
  get<R>(): Promise<R[]>;
  first<R>(): Promise<R | null>;
  firstOrFail<R>(): Promise<R>;
  value<T>(col): Promise<T | null>;
  pluck<T>(col): Promise<T[]>;
  count, sum, avg, min, max, exists, doesntExist
  insert / insertGetId / update / delete / increment / decrement
}
```

## 3. Invariants

- **INV-QB-1:** Every chain method returns a _new_ QueryBuilder instance. The receiver is never mutated.
- **INV-QB-2:** A QueryBuilder constructed via `builder()` (no connection) is a pure AST builder; calling an execution method on it throws `Error('QueryBuilder has no connection bound')`.
- **INV-QB-3:** The default boolean conjunction is `and`. Chains using `orWhere` introduce an `or`; the very first where clause's boolean is recorded but never rendered (the grammar elides it for the leading clause).
- **INV-QB-4:** `where(callback)` introduces a _single_ `WhereNested` node whose `.state.wheres` are the callback's clauses. The callback executes synchronously.
- **INV-QB-5:** `whereIn(col, [])` produces a node that compiles to `0 = 1` so an empty set yields zero rows uniformly. (See grammar §5 EC-GRAM equivalent.)
- **INV-QB-6:** Aggregate methods set `state.aggregate` and clear `state.orders`, `state.limit`, `state.offset` _for the compiled aggregate query only_. The receiver is not mutated.
- **INV-QB-7:** `forPage(page, perPage)` sets `offset = (page - 1) * perPage` and `limit = perPage`. Both must be ≥ 1.

## 4. Algorithm / Behavior

### `clone(patch)`

Spread the existing state and overlay `patch`; wrap in a new QueryBuilder bound to the same connection.

### `where(...)` overload resolution

```
if first arg is function: build nested state, append WhereNested.
elif third arg is undefined: operator ← '='; value ← second arg.
else: operator ← second arg; value ← third arg.
append WhereBasic { boolean, not, column, operator, value }.
```

### `aggregate(fn, column)`

```
state' ← { ...state, aggregate: { fn, columns: column === '*' ? [] : [column] }, orders: [], limit: undefined, offset: undefined }
compile state' via grammar.compileSelect
read first row's "aggregate" column; coerce to number.
```

### Execution methods

Each terminal method calls `connection.grammar.compileXxx(state)` followed by `connection.xxx(sql, bindings)`. The Connection layer adds timing + events.

## 5. Edge Cases

| #        | Trigger                                           | Expected behaviour                                                             | Fixture                                                                                                |
| -------- | ------------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| EC-QB-01 | `where(col, value)` (2-arg)                       | Operator defaults to `=`.                                                      | `qb.where.two_arg_default_eq`                                                                          |
| EC-QB-02 | `whereIn(col, [])`                                | Empty set; compiles to `0 = 1`.                                                | `qb.where.in_empty`                                                                                    |
| EC-QB-03 | `where(callback)` with callback that adds nothing | Renders no nested clause.                                                      | `qb.where.empty_nested` (the nested compiles to `()` which is invalid; grammar must skip empty nested) |
| EC-QB-04 | `limit(-1)` or non-integer                        | Throws `RangeError`.                                                           | `qb.limit.invalid`                                                                                     |
| EC-QB-05 | `aggregate` after `orderBy/limit/offset`          | The aggregate compile drops those. The original builder retains them.          | `qb.aggregate.drops_paging`                                                                            |
| EC-QB-06 | Mixed `where` + `orWhere` chain                   | Boolean recorded per-clause; leading clause's boolean ignored at compile time. | `qb.where.or_chain`                                                                                    |
| EC-QB-07 | `toSql()` on a connection-less builder            | Throws.                                                                        | `qb.exec.no_connection`                                                                                |
| EC-QB-08 | `first()` returns null                            | Promise resolves to `null`. `firstOrFail()` throws `ModelNotFoundError`.       | `qb.first.empty`                                                                                       |
| EC-QB-09 | `count('*')`                                      | Renders `count(*)`; reads `aggregate` column.                                  | `qb.aggregate.count_star`                                                                              |

## 6. Dependencies

- `02-grammar` (compiles the AST)
- `01-connection` (executes compiled SQL)

## 7. SQL Mapping

Pinned in §7 of `02-grammar.md` — cross-reference rather than duplicate.

## 8. Fixtures

`docs/fixtures/scenarios/qb/*.json`. Each fixture lists `operations` (a sequence of method calls with args) and the `expected.sql` per dialect. The reference test runner (`packages/core/tests/conformance.ts`) replays the operations against a fresh builder and asserts the compiled output.

## 9. Conformance Checklist

- `qb.where.basic`
- `qb.where.two_arg_default_eq`
- `qb.where.or_chain`
- `qb.where.in`
- `qb.where.in_empty`
- `qb.where.null`
- `qb.where.between`
- `qb.where.nested`
- `qb.where.exists`
- `qb.where.raw`
- `qb.join.inner`
- `qb.join.left_callback`
- `qb.order.basic`
- `qb.order.multiple`
- `qb.group.with_having`
- `qb.limit.offset`
- `qb.limit.invalid`
- `qb.select.distinct`
- `qb.select.raw`
- `qb.aggregate.count_star`
- `qb.aggregate.sum`
- `qb.aggregate.drops_paging`
- `qb.insert.single`
- `qb.insert.bulk`
- `qb.update.basic`
- `qb.update.raw_value`
- `qb.delete.basic`
- `qb.exec.no_connection`
- `qb.first.empty`

## 10. Port Notes

- Immutability matters. A port that mutates the builder breaks user code that branches off a shared base (`const recent = users.where('active', 1); recent.where('admin', true).get(); recent.count()`).
- The `where` overloads tend to be the trickiest part to port. In a typed language without overloads (Go, Rust), expose distinct method names: `where_op`, `where_eq`, `where_in`, `where_nested`, then have a thin façade if you want JS-like sugar.
- `whereIn(col, [])` returning false rather than dropping the clause is deliberate: a chain like `where('active', 1).whereIn('id', userInputIds)` should produce zero rows when the user passes an empty list, not all-active rows.
