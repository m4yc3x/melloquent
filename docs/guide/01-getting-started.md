# Getting started

> **Audience:** developers using melloquent in a Node 24 project. For the spec
> view (porting / LLM agents), start at [`docs/silos/README.md`](../silos/README.md).

## Install

```bash
pnpm add @melloquent/core @melloquent/sqlite
# or
npm install @melloquent/core @melloquent/sqlite
```

| Package                | Required?           | What it gives you                                      |
| ---------------------- | ------------------- | ------------------------------------------------------ |
| `@melloquent/core`     | yes                 | Model, query builder, schema builder, migration runner |
| `@melloquent/sqlite`   | one driver required | SQLite driver + grammar (built on `better-sqlite3`)    |
| `@melloquent/postgres` | (Phase 2)           | Postgres driver + grammar                              |
| `@melloquent/mysql`    | (Phase 2)           | MySQL driver + grammar                                 |
| `@melloquent/cli`      | optional            | `melloquent` CLI for migrations + scaffolding          |

Engines: **Node 24 or newer**, ESM only. melloquent uses Node 24's native
type-stripping in development; consumers compile for production with
`tsc` or `tsup`.

## Boot the Manager

A `Manager` owns named connections. Configure it once at startup and call
`.boot()` so models can find it.

```ts
import { Manager } from '@melloquent/core';
import { sqlite } from '@melloquent/sqlite';

const db = new Manager({
  default: 'main',
  connections: {
    main: sqlite({ filename: 'app.sqlite' }),
  },
}).boot();
```

For tests use `sqlite({ filename: ':memory:' })`.

## Define a model

Models are TypeScript classes with `static` fields:

```ts
import { Model } from '@melloquent/core';

class User extends Model {
  public static override readonly table = 'users';
  public static override readonly fillable = ['name', 'email'] as const;
  public static override readonly casts = { is_active: 'boolean' } as const;
}
```

Convention over configuration: the table defaults to nothing (you must set
it), the primary key defaults to `id`, timestamps are on by default.

## Read

```ts
const all = await User.all();
const one = await User.find(1);
const byEmail = await User.query().where('email', 'a@x.io').first();

const recentActive = await User.query()
  .where('is_active', true)
  .orderByDesc('created_at')
  .limit(10)
  .get();
```

## Write

```ts
const u = await User.create({ name: 'Alice', email: 'a@x.io' });

u.setAttribute('name', 'Alicia');
await u.save(); // updates only the dirty subset

await u.delete();
```

## Transactions

```ts
await db.transaction(async () => {
  const u = await User.create({ name: 'In TX', email: 't@x.io' });
  await u.delete();
});
```

If the callback throws, melloquent rolls back and re-throws the original error.
Nested calls automatically use SAVEPOINTs.

## Raw queries

The fluent surface should cover almost everything; for the rest, drop down:

```ts
const rows = await db
  .connection()
  .select('select count(*) as n from users where active = ?', [true]);
```

## Where to next

- [Defining models](./02-defining-models.md)
- [The query builder](./03-querying.md) — the full fluent API
- [Migrations](./05-migrations.md) _(Phase 2)_
- [Relationships](./04-relationships.md) _(Phase 2)_
