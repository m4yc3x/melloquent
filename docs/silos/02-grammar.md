# Silo: Grammar (02)

## 1. Purpose

A Grammar takes the QueryBuilder's AST (or a Blueprint, for DDL) and compiles it into a SQL string + binding array for one specific dialect. Grammars are **pure**: no I/O, no caching, no shared mutable state. Every dialect provides its own subclass; the abstract base centralises the parts that don't vary.

## 2. Inputs & Outputs

```ts
abstract class Grammar {
  abstract readonly dialect: 'sqlite' | 'postgres' | 'mysql' | 'mssql';

  // SELECT / INSERT / UPDATE / DELETE
  abstract compileSelect(state: QueryState): Compiled;
  abstract compileInsert(state: QueryState, rows: ReadonlyArray<Row>): Compiled;
  abstract compileInsertGetId(state: QueryState, row: Row, pk: string): Compiled;
  abstract compileUpdate(state: QueryState, values: Row): Compiled;
  abstract compileDelete(state: QueryState): Compiled;
  abstract compileTruncate(table: string): Compiled;

  // Aggregates
  abstract compileExists(state: QueryState): Compiled;

  // DDL — Phase 2
  abstract compileCreateTable(blueprint: Blueprint): Compiled[];
  abstract compileAlterTable(blueprint: Blueprint): Compiled[];
  abstract compileDropTable(table: string, ifExists: boolean): Compiled;

  // Identifier and parameter handling
  abstract wrap(identifier: string): string;
  abstract parameter(index: number): string;

  // Convenience
  wrapTable(table: string): string;
  wrapColumn(column: string): string;
  columnize(columns: ReadonlyArray<string>): string;
}

interface Compiled {
  readonly sql: string;
  readonly bindings: ReadonlyArray<Binding>;
}
```

`QueryState` is the immutable AST produced by the QueryBuilder; see silo `03-query-builder` section 2.

## 3. Invariants

- **INV-GRAM-1:** Every method is a pure function of its inputs. No member writes, no globals.
- **INV-GRAM-2:** Output `bindings` are in left-to-right SQL order. Re-ordering during compilation must reorder bindings consistently.
- **INV-GRAM-3:** Identifier quoting uses the dialect's native style and is applied uniformly. A column named `"select"` survives compilation.
- **INV-GRAM-4:** The base class `wrapTable` / `wrapColumn` split a dotted identifier on `.`, wrap each segment, and rejoin with `.`. The empty segment is rejected.
- **INV-GRAM-5:** Unknown clause types in a `QueryState` (e.g., a future addition) cause `compile*` to throw `GrammarUnsupportedError`, never to silently drop the clause.
- **INV-GRAM-6:** `parameter(index)` is the _only_ place the dialect's placeholder shape is encoded. Everything else uses `parameter(i)` to render placeholders, so backends with different shapes need only override that one method.
- **INV-GRAM-7:** Compilation is total: any `QueryState` that the QueryBuilder can construct compiles successfully (or throws `GrammarUnsupportedError` with a stable name).

## 4. Algorithm / Behavior

### Identifier wrapping

| Dialect  | Quote char         | Escape strategy    |
| -------- | ------------------ | ------------------ |
| sqlite   | `"` (double quote) | Doubled inside     |
| postgres | `"` (double quote) | Doubled inside     |
| mysql    | `` ` `` (backtick) | Doubled inside     |
| mssql    | `[`/`]`            | `]` doubled inside |

```
wrap(id):
  if id == '*': return '*'
  if id contains '.':
    return id.split('.').map(wrap).join('.')
  if id.endsWith(' as <alias>') (case-insensitive):
    [orig, _, alias] = split
    return wrap(orig) + ' as ' + wrap(alias)
  return open_quote + id.replace(quote, double_quote) + close_quote
```

### Parameter placeholders

| Dialect  | `parameter(0)` | `parameter(1)` | …     |
| -------- | -------------- | -------------- | ----- |
| sqlite   | `?`            | `?`            | `?`   |
| mysql    | `?`            | `?`            | `?`   |
| postgres | `$1`           | `$2`           | `$3`  |
| mssql    | `@p0`          | `@p1`          | `@p2` |

The compiler keeps a counter; each binding emitted increments it.

### `compileSelect(state)`

Assemble these clauses in order, skipping any that are absent in `state`:

1. `select` (`select` columns | `select distinct` columns | `select <expr>`)
2. `from` (with optional `as <alias>`)
3. `joins` — each as `<type> join <table> on <condition>` (or `… using (…)`)
4. `wheres` — joined by `and` / `or` per `boolean` field on each WhereNode
5. `groupBy`
6. `havings` — same shape as `wheres`
7. `orders`
8. `limit` / `offset`
9. `for share` / `for update` (lock)

Bindings are accumulated in _clause order_ (where, having, …). `select`-clause subqueries contribute their bindings in the position the SQL is rendered.

### `compileInsert(state, rows)`

```
insert into <table> (<col1>, <col2>, …) values
  (<param>, <param>, …),
  (<param>, <param>, …),
  …
```

- Column list is the **union** of keys across all rows; missing values become explicit `null` bindings (so all rows have the same column count).
- Rows are emitted in order; bindings flow in row-major order.

### `compileInsertGetId(state, row, pk)`

- **sqlite / mysql:** identical to `compileInsert` for a single row; the driver retrieves the id post-execute via `lastInsertRowid` / `insertId`.
- **postgres:** appends ` returning <pk>` to the compiled SQL; driver reads row 0 column 0.

### `compileUpdate(state, values)`

```
update <table> set <col1> = <param>, <col2> = <param>, …
  [<joins>] -- mysql only; sqlite/postgres update from
  [where ...]
```

- Bindings: SET values first, then WHERE bindings.
- MySQL supports JOINs in UPDATE; SQLite and Postgres use `update … from` or correlated subqueries (Phase 1 emits the simple form only).

### `compileDelete(state)`

```
delete from <table> [where ...]
```

### `compileTruncate(table)`

- **sqlite:** `DELETE FROM <table>; DELETE FROM sqlite_sequence WHERE name = <table>;` (compiled as two `Compiled` entries returned together).
- **mysql / postgres:** `TRUNCATE TABLE <table> [RESTART IDENTITY] [CASCADE]`.

### `compileExists(state)`

```
select exists (<inner select>) as exists_
```

The inner select uses the same `state` but with `limit 1` forced and `select 1` as projection.

## 5. Edge Cases

| #          | Trigger                                                  | Expected behaviour                                                                                 | Fixture                            |
| ---------- | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ---------------------------------- |
| EC-GRAM-01 | An identifier containing the dialect's own quote char    | Quote is doubled inside; wrapping does not break.                                                  | `grammar.wrap.embedded_quote`      |
| EC-GRAM-02 | An identifier `* `                                       | Returned literally as `*` (no quoting).                                                            | `grammar.wrap.star`                |
| EC-GRAM-03 | A dotted identifier `users.id`                           | Each segment wrapped independently and rejoined.                                                   | `grammar.wrap.dotted`              |
| EC-GRAM-04 | Empty INSERT (no columns)                                | Throws `GrammarUnsupportedError`.                                                                  | `grammar.insert.empty`             |
| EC-GRAM-05 | INSERT with ragged rows (different keys)                 | Column union; missing keys → `null` binding.                                                       | `grammar.insert.ragged`            |
| EC-GRAM-06 | UPDATE with no values                                    | Throws `GrammarUnsupportedError`.                                                                  | `grammar.update.empty`             |
| EC-GRAM-07 | DELETE with no WHERE                                     | Compiles to unconditional DELETE. (Whether to forbid is a higher-layer policy, not the grammar's.) | `grammar.delete.no_where`          |
| EC-GRAM-08 | A binding of type `Date`                                 | Bound as a `Date`; the driver formats per dialect. The grammar emits a placeholder, no formatting. | `grammar.binding.date_passthrough` |
| EC-GRAM-09 | A `ColumnExpression` (raw SQL fragment) used in `select` | Rendered verbatim; its own bindings are appended at its position.                                  | `grammar.select.raw`               |
| EC-GRAM-10 | An unsupported `WhereNode.kind` (forward-compat)         | Throws `GrammarUnsupportedError` with the kind name in the message.                                | `grammar.where.unsupported_kind`   |

## 6. Dependencies

- `00-glossary`
- `19-driver-contract` (defines `Binding`, `Compiled`)

## 7. SQL Mapping

Canonical inputs and their outputs across all Phase 1 dialects.

### `select * from users where id = 1`

|           |                                                           |
| --------- | --------------------------------------------------------- |
| **input** | `from('users').where('id', '=', 1)`                       |
| sqlite    | `select * from "users" where "id" = ?` — bindings `[1]`   |
| postgres  | `select * from "users" where "id" = $1` — bindings `[1]`  |
| mysql     | ``select * from `users` where `id` = ?`` — bindings `[1]` |

### `insert into users(name, email) values (…)` returning id

|           |                                                                                                          |
| --------- | -------------------------------------------------------------------------------------------------------- |
| **input** | `insertGetId({name: 'a', email: 'b'})` on `users`, pk `id`                                               |
| sqlite    | `insert into "users" ("email", "name") values (?, ?)` — bindings `["b", "a"]`; id from `lastInsertRowid` |
| postgres  | `insert into "users" ("email", "name") values ($1, $2) returning "id"` — bindings `["b", "a"]`           |
| mysql     | ``insert into `users` (`email`, `name`) values (?, ?)`` — bindings `["b", "a"]`; id from `insertId`      |

(Column ordering is alphabetical inside the grammar to make output deterministic; bindings follow column order.)

### `update users set votes = votes + 1 where id = 1`

Phase 1 expresses `votes + 1` as a `RawExpression`; the SET clause renders it verbatim:

|          |                                                                            |
| -------- | -------------------------------------------------------------------------- |
| sqlite   | `update "users" set "votes" = votes + 1 where "id" = ?` — bindings `[1]`   |
| postgres | `update "users" set "votes" = votes + 1 where "id" = $1` — bindings `[1]`  |
| mysql    | ``update `users` set `votes` = votes + 1 where `id` = ?`` — bindings `[1]` |

(The Phase 1 surface exposes `increment(col, amount)` as sugar; the AST it produces is a raw expression. See QueryBuilder silo §4.)

## 8. Fixtures

`docs/fixtures/scenarios/grammar/*.json`. Each fixture pins all three Phase 1 dialect outputs.

## 9. Conformance Checklist

- `grammar.wrap.basic`
- `grammar.wrap.dotted`
- `grammar.wrap.embedded_quote`
- `grammar.wrap.star`
- `grammar.parameter.placeholder`
- `grammar.select.basic`
- `grammar.select.distinct`
- `grammar.select.with_alias`
- `grammar.select.raw`
- `grammar.where.basic`
- `grammar.where.in`
- `grammar.where.null`
- `grammar.where.between`
- `grammar.where.nested`
- `grammar.join.inner`
- `grammar.join.left`
- `grammar.order.basic`
- `grammar.order.multiple`
- `grammar.group.with_having`
- `grammar.limit.offset`
- `grammar.insert.single`
- `grammar.insert.bulk`
- `grammar.insert.ragged`
- `grammar.insert.empty`
- `grammar.insert_get_id.postgres_returning`
- `grammar.update.basic`
- `grammar.update.empty`
- `grammar.delete.basic`
- `grammar.delete.no_where`
- `grammar.truncate.basic`
- `grammar.exists.basic`
- `grammar.binding.date_passthrough`
- `grammar.where.unsupported_kind`

## 10. Port Notes

- The base class is small. Most code lives in dialect subclasses; share by composition, not inheritance, beyond what the base offers.
- For Postgres `RETURNING`: do _not_ generalise to MySQL/SQLite. They use a different mechanism (`lastInsertRowid` / `insertId`) handled in the Driver. Mixing the two leaks vendor concerns into the grammar.
- A purist port may make Grammar a function set rather than a class. Functionally equivalent. Keep the surface 1:1 with the typed interface above to retain fixture compatibility.
- Postgres requires `:: type` casts in some edge cases (`bytea`, `json`). Phase 1 omits them; the binding type union covers Phase 1's needs. Re-introduce in Phase 5.
