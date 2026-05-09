# Silos — the normative spec for melloquent

A **silo** is a self-contained, language-agnostic specification of a single module of melloquent. The reference implementation lives in TypeScript (`packages/core`), but every silo is written so a developer (or an LLM agent) can re-implement that module in any language and prove the port correct against the shared fixture suite.

## Audience

| If you are…                                                            | Read silos for…                                                                |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| A user of the TypeScript library                                       | Mental model + edge cases. Prefer `docs/guide/` for usage.                     |
| A maintainer of melloquent                                             | Source of truth for **behaviour**. Code that disagrees with the silo is a bug. |
| A porter (human or LLM) re-implementing melloquent in another language | The spec. Implement silo-by-silo in dependency order, run fixtures, ship.      |

## Reading order

Silos are numbered by **layer**, not by importance. A typical port follows the dependency DAG:

```
00-glossary
  └── 19-driver-contract
        └── 02-grammar
              └── 03-query-builder
                    ├── 04-schema-builder ──► 05-migrations
                    └── 06-model-attributes
                          ├── 07-model-casts
                          ├── 08-model-events
                          ├── 15-scopes
                          ├── 16-soft-deletes
                          ├── 17-pagination-chunking
                          ├── 14-eager-loading
                          └── relations: 09, 10, 11, 12, 13
                                └── 18-cli (depends on 04 + 05)
```

Each silo declares its own dependencies in section **6. Dependencies**. The DAG is rebuilt by `scripts/docs-check.ts` and verified to be acyclic.

## The silo template

**Every silo file has exactly these 10 sections, in this order, with these headings.** `docs:check` enforces this so an LLM can mechanically extract a section.

```markdown
# Silo: <Module Name> (<id>)

## 1. Purpose

One paragraph: what problem this module solves and why it exists.

## 2. Inputs & Outputs

The public contract as a typed signature. Inputs (with types and constraints),
return values, exceptions raised, side effects (I/O, mutations, events emitted).

## 3. Invariants

Statements that must always hold. Numbered. Each is testable in isolation.
Example: "INV-QB-1: A QueryBuilder is immutable; every chained method returns
a new instance whose state derives from the receiver's."

## 4. Algorithm / Behavior

For each public operation, stepwise pseudocode. Language-agnostic. Use
typed pseudo-syntax (snake_case identifiers, explicit types). Cover the
happy path first; defer error cases to section 5.

## 5. Edge Cases

A flat enumerated list. Each entry: (a) trigger, (b) expected behaviour,
(c) fixture id that proves it. Edge cases that cannot be expressed as a
fixture must be justified in the same entry.

## 6. Dependencies

Other silos this one calls into. List by id. The DAG must be acyclic.

## 7. SQL Mapping

Only for silos that emit SQL. For each canonical input, show the compiled
SQL in every supported dialect (sqlite / postgres / mysql / …). Bindings
are listed separately. Identifier quoting and parameter style differ per
dialect; this section pins down both.

## 8. Fixtures

Cross-references to `docs/fixtures/scenarios/<silo-id>/*.json`. Every
behaviour described in section 4 or 5 must point at a fixture here.

## 9. Conformance Checklist

A flat list of fixture ids. A port is "conformant for this silo" iff every
id in this list passes against the port's implementation.

## 10. Port Notes

Optional. Language-specific gotchas observed during reference porting
(e.g., "Python's `datetime.datetime` doesn't preserve sub-second precision
on SQLite; serialize via ISO-8601 strings and round-trip-test").
```

## Fixture format

Every behavioural claim in a silo is backed by a JSON fixture. Fixtures are language-agnostic — a port re-implements only the runner, not the data.

```json
{
  "id": "qb.where.basic",
  "silo": "03-query-builder",
  "description": "where(col, value) generates parameterized SQL",
  "input": {
    "operations": [
      { "op": "from", "args": ["users"] },
      { "op": "where", "args": ["a", "=", 1] }
    ]
  },
  "expect": {
    "sql": {
      "sqlite": "select * from \"users\" where \"a\" = ?",
      "postgres": "select * from \"users\" where \"a\" = $1",
      "mysql": "select * from `users` where `a` = ?"
    },
    "bindings": [1]
  }
}
```

| Field              | Required            | Meaning                                                                                                                                                |
| ------------------ | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`               | yes                 | Globally unique. Convention: `<silo-prefix>.<feature>.<variant>`.                                                                                      |
| `silo`             | yes                 | Silo id this fixture belongs to. Exactly one silo.                                                                                                     |
| `description`      | yes                 | Human-readable. Shown in test runner output.                                                                                                           |
| `input.operations` | yes                 | A list of `{op, args}` pairs to apply to a fresh builder/blueprint/etc. The `op` names are normative: each silo lists the ops it accepts in section 2. |
| `expect.sql`       | for SQL silos       | Map of dialect → expected SQL string. Every dialect supported by the silo must appear.                                                                 |
| `expect.bindings`  | for SQL silos       | The parameter list, in order, after compilation.                                                                                                       |
| `expect.result`    | for execution silos | The expected return value (rows / model / boolean).                                                                                                    |
| `expect.throws`    | optional            | Error class name + matcher; if present, the runner must catch a matching throw.                                                                        |

## Authoring rules

1. **No prose-only specifications.** Every behavioural claim must point at either a fixture or a numbered invariant.
2. **No trailing TODO.** A silo without all 10 sections fails `docs:check` and blocks merge.
3. **Public-API coverage is enforced.** Every exported symbol in `packages/core/src` must be referenced from a silo (`docs:check` walks the public API and the silos).
4. **Bindings are values, not strings.** Fixtures express bindings as JSON values; runners convert to driver-native types.
5. **Stable identifiers.** Once published, a fixture id is permanent; rename means a new id with `@deprecated` on the old one.

## How a port consumes silos

1. Read `00-glossary` to learn the terms.
2. Read `19-driver-contract` and `02-grammar` together — the lower layer.
3. Implement the driver and grammar in the target language; run the grammar fixtures (`docs/fixtures/scenarios/grammar/*.json`).
4. Continue in dependency order. After each silo, run that silo's conformance checklist.
5. The port is **release-ready** when every fixture in `docs/fixtures/scenarios/` passes.

`docs/porting/README.md` walks through this end-to-end with concrete steps.
