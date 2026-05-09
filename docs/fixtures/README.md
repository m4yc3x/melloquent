# Fixtures

Language-agnostic test scenarios. Every behavioural claim in `docs/silos/*.md` points at one or more fixtures here. A port re-implements only the test runner; fixtures are reused verbatim.

## Layout

```
fixtures/
├─ schemas/         # JSON descriptions of test database schemas
└─ scenarios/
    ├─ qb/         # query-builder fixtures
    ├─ grammar/    # grammar fixtures (subset that doesn't depend on a builder)
    ├─ model/      # model-level fixtures (no DB needed)
    └─ driver/     # driver-level fixtures (require a live DB)
```

## Format

```jsonc
{
  "id": "<silo-prefix>.<feature>.<variant>", // unique
  "silo": "03-query-builder",
  "description": "Human-readable, shown in test output",

  // Operations to apply to a fresh subject. The op names are normative; each
  // silo lists the ops it accepts.
  "input": {
    "operations": [
      { "op": "from", "args": ["users"] },
      { "op": "where", "args": ["a", "=", 1] },
    ],
  },

  // For SQL-emitting silos: per-dialect expected output + bindings.
  "expect": {
    "sql": {
      "sqlite": "select * from \"users\" where \"a\" = ?",
      "postgres": "select * from \"users\" where \"a\" = $1",
      "mysql": "select * from `users` where `a` = ?",
    },
    "bindings": [1],
  },
}
```

`expect.bindings` are JSON values; runners convert to driver-native types.

## Adding a fixture

1. Pick a stable id under the appropriate silo's prefix.
2. Reference the id from at least one silo's section 9 ("Conformance Checklist").
3. `node --run docs:check` enforces the back-references and the JSON schema.

## Running

`pnpm test:conformance` loads every fixture under `scenarios/qb/` and `scenarios/grammar/` and exercises them against the JS reference implementation across each dialect grammar. Driver-level fixtures (`scenarios/driver/`) are run by each driver package's integration suite.
