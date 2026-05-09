# ADR 0001: No decorators in core

**Status:** accepted (2026-05-08)

## Context

Eloquent uses PHP traits + class properties; TypeScript ORMs typically use
decorators (`@Entity`, `@Column`, `@PrimaryGeneratedColumn`). Decorators are
a divisive feature in TS — TC39 stage-3 decorators differ from TypeScript's
historical "experimental" decorators, and **neither flavour is "erasable"
syntax** under Node 24's `--experimental-strip-types`. Using them in core
forces every consumer through a full TypeScript build (`tsx`, `swc`, `tsc`)
and disqualifies the zero-build dev story Node 24 makes possible.

## Decision

`@melloquent/core` is **decorator-free**. Models declare their schema via
static class fields:

```ts
class User extends Model {
  public static override readonly table = 'users';
  public static override readonly fillable = ['name', 'email'] as const;
  public static override readonly casts = { is_active: 'boolean' } as const;
}
```

This shape mirrors Eloquent's `protected $table`, `$fillable`, `$casts`
1:1 — closer to the PHP original than any decorator alternative — and
runs natively under Node 24 without a build step.

A future opt-in package `@melloquent/decorators` may layer decorators over
the static-field API for teams that already have a build pipeline and prefer
the TypeORM aesthetic. It will use the same underlying `Model` class.

## Consequences

- **+** Zero-build dev: clone, `pnpm install`, `node --test`, done.
- **+** Consumers can inspect a model's configuration with plain reflection
  (`User.fillable`); no metadata reflection or `Reflect.metadata` polyfills.
- **+** ESLint can read the configuration statically, enabling lint rules
  like "every `fillable` entry must have a column in the migration".
- **−** Boilerplate is slightly more verbose than `@Column()`.
- **−** `static override` is a small ergonomic cost vs writing decorators.
- **−** Users who _want_ decorators have to wait for the optional package.

## Alternatives considered

1. **Decorators in core** — rejected for the build-step cost.
2. **Schema-first DSL (à la Prisma)** — rejected because it's the opposite
   of Eloquent's "model is the schema" philosophy. melloquent is explicitly
   ActiveRecord, not DataMapper.
