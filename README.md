# melloquent

> An ActiveRecord ORM for Node 24 + TypeScript, modelled on Laravel's
> [Eloquent](https://laravel.com/docs/eloquent). Faithful API, strict types,
> language-agnostic specification docs.

> MELLOQUENT IS IN EARLY DEVELOPMENT, IT IS NOT INTENDED FOR PRODUCTION USE !!!

[![CI](https://img.shields.io/badge/ci-pending-lightgrey)](.github/workflows/ci.yml)
[![Node 24](https://img.shields.io/badge/node-%E2%89%A524-brightgreen)](.nvmrc)
[![Status](https://img.shields.io/badge/phase-1%20%E2%80%94%20MVP-orange)](docs/silos/README.md)

## Why melloquent

Node has Prisma, Drizzle, TypeORM, MikroORM. None reproduce Eloquent's
_ActiveRecord + convention-over-configuration + fluent relationships_ feel.
melloquent does — with first-class TypeScript types and a stricter posture
than the PHP original.

A second, equally important deliverable: **documentation structured as
language-agnostic "silos"** so a developer or LLM agent can port melloquent
to Python / Go / Rust / Kotlin with mechanical accuracy. See
[`docs/silos/README.md`](docs/silos/README.md) and
[`docs/porting/README.md`](docs/porting/README.md).

## Status

Phase 1 (this release): **MVP** — Connection, QueryBuilder, Eloquent Model,
SQLite driver, casts, transactions. Phase 2 introduces Postgres + MySQL,
migrations, and the basic `hasOne`/`hasMany`/`belongsTo` relations. Full
roadmap in [`docs/silos/README.md`](docs/silos/README.md) and the original
plan.

## Install

```bash
pnpm add @melloquent/core @melloquent/sqlite
```

| Package                                   | Status   | Description                                                              |
| ----------------------------------------- | -------- | ------------------------------------------------------------------------ |
| [`@melloquent/core`](./packages/core)     | Phase 1  | Model, query builder, schema builder, migration runner — driver-agnostic |
| [`@melloquent/sqlite`](./packages/sqlite) | Phase 1  | SQLite driver + grammar (`better-sqlite3`)                               |
| `@melloquent/postgres`                    | Phase 2  | Postgres driver + grammar (`pg`)                                         |
| `@melloquent/mysql`                       | Phase 2  | MySQL driver + grammar (`mysql2`)                                        |
| `@melloquent/cli`                         | Phase 2  | `melloquent` CLI for migrations + scaffolding                            |
| `@melloquent/decorators`                  | Phase 5+ | Optional decorator wrappers                                              |

## 60-second tour

```ts
import { Manager, Model } from '@melloquent/core';
import { sqlite } from '@melloquent/sqlite';

new Manager({
  default: 'main',
  connections: { main: sqlite({ filename: 'app.sqlite' }) },
}).boot();

class User extends Model {
  public static override readonly table = 'users';
  public static override readonly fillable = ['name', 'email'] as const;
  public static override readonly casts = { is_active: 'boolean' } as const;
}

const u = await User.create({ name: 'Alice', email: 'a@x.io' });

await User.query().where('is_active', true).orderByDesc('created_at').limit(10).get();
```

Full walkthrough: [`docs/guide/01-getting-started.md`](docs/guide/01-getting-started.md).

## Development

```bash
pnpm install
pnpm typecheck
pnpm lint
pnpm test
pnpm --filter blog-sqlite-example start
```

Requires **Node 24+** and **pnpm 9+**. The repo runs `.ts` files directly via
Node's native type-stripping (`--experimental-strip-types`); no separate
build step is needed for development.

## Repo layout

```
melloquent/
├─ packages/
│   ├─ core/                 # Model, query/schema builders, grammar base, migrations
│   ├─ sqlite/               # SqliteDriver + SqliteGrammar
│   ├─ postgres/  (Phase 2)
│   ├─ mysql/     (Phase 2)
│   ├─ cli/       (Phase 2)
│   └─ testing/   (Phase 4)
├─ docs/
│   ├─ guide/               # narrative, task-oriented (developers)
│   ├─ silos/               # normative spec, one per module (developers + porters)
│   ├─ adr/                 # architecture decision records
│   ├─ porting/             # how to port melloquent to other languages
│   └─ fixtures/            # JSON scenarios — the executable spec
├─ examples/
│   └─ blog-sqlite/
└─ scripts/
```

## Standards

This project is held to a deliberately strict bar:

- TypeScript: `strict` + `noUncheckedIndexedAccess` + `exactOptionalPropertyTypes` + `noImplicitOverride` + ...
- ESLint: `typescript-eslint/strict-type-checked` + `stylistic-type-checked` + plugins (unicorn, import-x, n, promise)
- Prettier-formatted, lefthook pre-commit, conventional commits, changesets-driven releases
- Tests run via `node:test` — no Jest, no Vitest
- Public symbols documented and silo-referenced (lint enforced)

See [`eslint.config.js`](./eslint.config.js) and [`tsconfig.base.json`](./tsconfig.base.json) for the exact configuration.

## Documentation

| If you want to…                     | Read                                                                |
| ----------------------------------- | ------------------------------------------------------------------- |
| Use the library in a Node project   | [`docs/guide/`](./docs/guide)                                       |
| Understand a specific module        | [`docs/silos/`](./docs/silos)                                       |
| Port melloquent to another language | [`docs/porting/`](./docs/porting) and [`docs/silos/`](./docs/silos) |
| See an architectural decision       | [`docs/adr/`](./docs/adr)                                           |
| Run something concrete              | [`examples/`](./examples)                                           |

## License

MIT — see [`LICENSE`](./LICENSE).
