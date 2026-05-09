/**
 * Fixture-driven conformance suite.
 *
 * Loads every JSON scenario under `docs/fixtures/scenarios/qb/` and replays
 * its operations against a fresh QueryBuilder, then asserts the compiled
 * SQL/bindings match per dialect.
 *
 * The fixtures are language-agnostic — a port to Python/Go/Rust re-implements
 * only this runner; the scenarios themselves are reused verbatim.
 *
 * Usage: invoked by the workspace `pnpm test:conformance` script.
 */

import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { Grammar } from '../src/grammar/Grammar.ts';
import { placeholderDollar, placeholderQuestion } from '../src/grammar/identifier.ts';
import { builder, type QueryBuilder } from '../src/query/QueryBuilder.ts';

import type { Compiled, Dialect } from '../src/types.ts';

const FIXTURE_DIR = resolve(
  fileURLToPath(import.meta.url),
  '../../../../docs/fixtures/scenarios/qb',
);

/* ─── inline test grammars (one per dialect we pin in fixtures) ─── */

class QBGrammarSqlite extends Grammar {
  public override readonly dialect: Dialect = 'sqlite';
  protected override readonly openQuote = '"';
  protected override readonly closeQuote = '"';
  public override parameter(i: number): string {
    return placeholderQuestion(i);
  }
  public override compileTruncate(table: string): Compiled[] {
    return [{ sql: `delete from ${this.wrapTable(table)}`, bindings: [] }];
  }
}
class QBGrammarPostgres extends Grammar {
  public override readonly dialect: Dialect = 'postgres';
  protected override readonly openQuote = '"';
  protected override readonly closeQuote = '"';
  public override parameter(i: number): string {
    return placeholderDollar(i);
  }
  public override compileTruncate(table: string): Compiled[] {
    return [{ sql: `truncate table ${this.wrapTable(table)}`, bindings: [] }];
  }
}
class QBGrammarMysql extends Grammar {
  public override readonly dialect: Dialect = 'mysql';
  protected override readonly openQuote = '`';
  protected override readonly closeQuote = '`';
  public override parameter(i: number): string {
    return placeholderQuestion(i);
  }
  public override compileTruncate(table: string): Compiled[] {
    return [{ sql: `truncate table ${this.wrapTable(table)}`, bindings: [] }];
  }
}

const grammars: Readonly<Record<Dialect, Grammar>> = {
  sqlite: new QBGrammarSqlite(),
  postgres: new QBGrammarPostgres(),
  mysql: new QBGrammarMysql(),
  // mssql intentionally absent in Phase 1 fixtures
  mssql: new QBGrammarSqlite(),
};

/* ─── fixture types ──────────────────────────────────────────────── */

interface Operation {
  readonly op: string;
  readonly args?: readonly unknown[];
  readonly callback?: readonly Operation[];
  readonly rows?: readonly Record<string, unknown>[];
}

interface FixtureExpect {
  readonly sql?: Partial<Record<Dialect, string>>;
  readonly bindings?: readonly unknown[];
}

interface Fixture {
  readonly id: string;
  readonly silo: string;
  readonly description: string;
  readonly input: { readonly operations: readonly Operation[] };
  readonly expect: FixtureExpect;
}

/* ─── fixture loader ─────────────────────────────────────────────── */

function listJson(dir: string): string[] {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const name of entries) {
    const full = join(dir, name);
    const s = statSync(full);
    if (s.isDirectory()) {
      out.push(...listJson(full));
    } else if (name.endsWith('.json')) {
      out.push(full);
    }
  }
  return out;
}

function loadFixtures(): Fixture[] {
  return listJson(FIXTURE_DIR).map((path) => {
    const content = readFileSync(path, 'utf8');
    return JSON.parse(content) as Fixture;
  });
}

/* ─── operation replay ───────────────────────────────────────────── */

/**
 * Replay a sequence of `{op, args}` operations against a fresh builder.
 *
 * Recognised special ops (prefixed `_`):
 *   - `_insert`   — at end, signals the runner to compile via `compileInsert`
 *
 * All other ops are looked up by name on the QueryBuilder. The `where(callback)`
 * shape uses the `callback` field rather than `args`.
 */
function replay(ops: readonly Operation[]): {
  readonly state: QueryBuilder;
  readonly insertRows?: readonly Record<string, unknown>[];
} {
  let qb = builder();
  let insertRows: readonly Record<string, unknown>[] | undefined;

  for (const op of ops) {
    if (op.op === '_insert') {
      insertRows = op.rows ?? [];
      continue;
    }
    if (op.callback !== undefined) {
      const cb = op.callback;
      // Treat as `where((q) => replay(cb))`.
      const method = (qb as unknown as Record<string, unknown>)[op.op];
      if (typeof method !== 'function') {
        throw new Error(`fixture op "${op.op}" not found on QueryBuilder`);
      }
      qb = (method as (...a: unknown[]) => QueryBuilder).call(qb, (sub: QueryBuilder) => {
        let inner = sub;
        for (const innerOp of cb) {
          const innerMethod = (inner as unknown as Record<string, unknown>)[innerOp.op];
          if (typeof innerMethod !== 'function') {
            throw new Error(`fixture inner op "${innerOp.op}" not found`);
          }
          inner = (innerMethod as (...a: unknown[]) => QueryBuilder).call(
            inner,
            ...(innerOp.args ?? []),
          );
        }
      });
      continue;
    }
    const method = (qb as unknown as Record<string, unknown>)[op.op];
    if (typeof method !== 'function') {
      throw new Error(`fixture op "${op.op}" not found on QueryBuilder`);
    }
    qb = (method as (...a: unknown[]) => QueryBuilder).call(qb, ...(op.args ?? []));
  }

  return insertRows === undefined ? { state: qb } : { state: qb, insertRows };
}

/* ─── test driver ────────────────────────────────────────────────── */

const fixtures = loadFixtures();

void describe('Conformance — query builder fixtures', () => {
  for (const fx of fixtures) {
    void it(`${fx.id} — ${fx.description}`, () => {
      const replayed = replay(fx.input.operations);
      const expectedDialects = Object.keys(fx.expect.sql ?? {}) as Dialect[];

      for (const dialect of expectedDialects) {
        const grammar = grammars[dialect];
        const compiled =
          replayed.insertRows === undefined
            ? grammar.compileSelect(replayed.state.state)
            : grammar.compileInsert(replayed.state.state, replayed.insertRows as never);

        const expectedSql = fx.expect.sql?.[dialect];
        if (expectedSql !== undefined) {
          assert.equal(compiled.sql, expectedSql, `${fx.id} [${dialect}] sql`);
        }
        if (fx.expect.bindings !== undefined) {
          assert.deepEqual(
            [...compiled.bindings],
            fx.expect.bindings,
            `${fx.id} [${dialect}] bindings`,
          );
        }
      }
    });
  }
});
