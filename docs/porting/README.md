# Porting melloquent

This directory is the manual for re-implementing melloquent in another language. The audience is humans and LLM agents alike.

## TL;DR

1. Implement the **Driver** interface in your target language (silo `19`).
2. Implement the **Grammar** abstract base + the dialects you care about (silo `02`).
3. Implement the **QueryBuilder** (silo `03`), running its conformance fixtures against your driver+grammar pair.
4. Implement the **Connection** + **Manager** (silo `01`).
5. Implement **Model** attributes + casts (silos `06` + `07`).
6. Layer relationships (`09–13`), eager loading (`14`), scopes (`15`), soft deletes (`16`), pagination/chunking (`17`).
7. Wrap in your language's idiomatic CLI.

After every silo, run that silo's conformance checklist (its section 9). Don't move on until they pass.

## Why this works

melloquent's documentation is **normative** at the silo level: each silo specifies invariants, algorithms, edge cases, and references machine-checkable fixtures. The fixtures are JSON, not TypeScript — they consume identically from any language.

That means the only language-specific work is:

1. The runtime data types you map `Binding` to (e.g., `bytes` vs `Uint8Array` vs `[]byte`).
2. The async story (Promise / Future / async-await / channels).
3. Idiomatic naming on the public surface — `isFillable` becomes `is_fillable` in Python, `IsFillable` in Go.

The semantics — the SQL emitted, the sort order, the cast direction, the diff algorithm — are pinned by the silos and the fixtures.

## Order of operations

`docs/silos/README.md` shows the dependency DAG. The minimum path to a self-respecting port:

```
00-glossary
└── 19-driver-contract            (your DB client wrapper)
    └── 02-grammar                 (one dialect first; SQLite is easiest)
        └── 03-query-builder       (the bulk of the work — most fixtures live here)
            ├── 01-connection
            └── 06-model-attributes (+ 07-model-casts)
```

Stop here and you have a usable read/write ORM. Then ship in passes:

- **Pass 2:** schema-builder + migrations (`04`, `05`, `18`).
- **Pass 3:** simple relations (`09`, `10`).
- **Pass 4:** many-to-many (`11`), through (`12`), polymorphic (`13`).
- **Pass 5:** eager loading (`14`).
- **Pass 6:** scopes (`15`), soft deletes (`16`), pagination/chunking (`17`).
- **Pass 7:** events / observers (`08`).
- **Pass 8:** additional dialects (Postgres, MySQL).

## Conformance bar

A port is "conformant for silo X" when every fixture id listed in silo X's section 9 passes. A port is "release ready" when every fixture under `docs/fixtures/scenarios/` passes.

Conformance is checked by _re-implementing the test runner_ in your target language. The runner walks `docs/fixtures/scenarios/`, loads each `.json`, replays the operations against a fresh subject in your language, and asserts the expected SQL/bindings/result.

The reference runner (TypeScript) lives at `packages/core/tests/conformance.ts`; use it as a model.

## Mapping table (highlights)

| melloquent (TS)              | Python                                                | Go                                      | Rust                         |
| ---------------------------- | ----------------------------------------------------- | --------------------------------------- | ---------------------------- |
| `Binding` (union)            | `Union[str, int, float, bool, bytes, datetime, None]` | `interface{}` (constrained at boundary) | `enum Binding { ... }`       |
| `Model` (class)              | `Model` (class)                                       | generic `Model[T]` value + `ModelMeta`  | trait `Model` + struct       |
| `Connection.transaction(fn)` | async ctx mgr                                         | `func(*Tx) error`                       | `async fn(&Tx) -> Result<T>` |
| `() => Post` thunk           | `lambda: Post` (or string `'app.Post'`)               | `func() *Post`                          | `\|\| Post::class`           |
| `static fillable`            | `class fillable` (Pydantic-style)                     | struct field tag                        | derived via macro            |

Full table in `02-name-mapping.md` (TBD; ports add their column).

## When the silos and the code disagree

The silos win. File a bug.
