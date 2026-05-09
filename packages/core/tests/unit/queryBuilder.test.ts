import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { Grammar } from '../../src/grammar/Grammar.ts';
import { placeholderQuestion, placeholderDollar } from '../../src/grammar/identifier.ts';
import { raw } from '../../src/query/Expression.ts';
import { builder } from '../../src/query/QueryBuilder.ts';

import type { Compiled, Dialect } from '../../src/types.ts';

/** Inline grammars used purely for testing the QueryBuilder's AST output. */
class TestSqliteGrammar extends Grammar {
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

class TestPostgresGrammar extends Grammar {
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

class TestMysqlGrammar extends Grammar {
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

const sqlite = new TestSqliteGrammar();
const postgres = new TestPostgresGrammar();
const mysql = new TestMysqlGrammar();

void describe('QueryBuilder + Grammar — SELECT', () => {
  void it('compiles the empty select-all', () => {
    const q = builder().from('users');
    assert.equal(sqlite.compileSelect(q.state).sql, 'select * from "users"');
    assert.equal(postgres.compileSelect(q.state).sql, 'select * from "users"');
    assert.equal(mysql.compileSelect(q.state).sql, 'select * from `users`');
  });

  void it('compiles distinct with explicit columns', () => {
    const q = builder().from('users').distinct().select('id', 'name');
    assert.equal(sqlite.compileSelect(q.state).sql, 'select distinct "id", "name" from "users"');
  });

  void it('compiles a basic where with parameterized value', () => {
    const q = builder().from('users').where('id', '=', 1);
    const sql = sqlite.compileSelect(q.state);
    assert.equal(sql.sql, 'select * from "users" where "id" = ?');
    assert.deepEqual(sql.bindings, [1]);

    const pg = postgres.compileSelect(q.state);
    assert.equal(pg.sql, 'select * from "users" where "id" = $1');
    assert.deepEqual(pg.bindings, [1]);
  });

  void it('compiles where with default `=`', () => {
    const q = builder().from('users').where('email', 'a@b.com');
    assert.equal(sqlite.compileSelect(q.state).sql, 'select * from "users" where "email" = ?');
  });

  void it('compiles whereIn / whereNotIn', () => {
    const q = builder().from('users').whereIn('id', [1, 2, 3]);
    const c = sqlite.compileSelect(q.state);
    assert.equal(c.sql, 'select * from "users" where "id" in (?, ?, ?)');
    assert.deepEqual(c.bindings, [1, 2, 3]);
  });

  void it('compiles empty whereIn to a tautological false', () => {
    const q = builder().from('users').whereIn('id', []);
    assert.equal(sqlite.compileSelect(q.state).sql, 'select * from "users" where 0 = 1');
  });

  void it('compiles whereNull / whereNotNull', () => {
    const q1 = builder().from('users').whereNull('deleted_at');
    assert.equal(
      sqlite.compileSelect(q1.state).sql,
      'select * from "users" where "deleted_at" is null',
    );
    const q2 = builder().from('users').whereNotNull('email');
    assert.equal(
      sqlite.compileSelect(q2.state).sql,
      'select * from "users" where not "email" is null',
    );
  });

  void it('compiles between', () => {
    const q = builder().from('orders').whereBetween('amount', [10, 100]);
    const c = sqlite.compileSelect(q.state);
    assert.equal(c.sql, 'select * from "orders" where "amount" between ? and ?');
    assert.deepEqual(c.bindings, [10, 100]);
  });

  void it('compiles nested where via callback', () => {
    const q = builder()
      .from('users')
      .where('active', true)
      .where((sub) => {
        sub.where('a', 1).orWhere('b', 2);
      });
    const c = sqlite.compileSelect(q.state);
    assert.equal(c.sql, 'select * from "users" where "active" = ? and ("a" = ? or "b" = ?)');
    assert.deepEqual(c.bindings, [true, 1, 2]);
  });

  void it('compiles inner join', () => {
    const q = builder()
      .from('users')
      .join('posts', 'posts.user_id', '=', 'users.id')
      .where('users.active', true);
    const c = sqlite.compileSelect(q.state);
    assert.equal(
      c.sql,
      'select * from "users" inner join "posts" on "posts"."user_id" = "users"."id" where "users"."active" = ?',
    );
  });

  void it('compiles left join with callback', () => {
    const q = builder()
      .from('users')
      .leftJoin('posts', (j) => {
        j.on('posts.user_id', '=', 'users.id').orOn('posts.draft_id', '=', 'users.id');
      });
    assert.match(
      sqlite.compileSelect(q.state).sql,
      /left join "posts" on "posts"\."user_id" = "users"\."id" or "posts"\."draft_id" = "users"\."id"/,
    );
  });

  void it('compiles order / limit / offset', () => {
    const q = builder()
      .from('users')
      .orderBy('created_at', 'desc')
      .orderBy('name')
      .limit(10)
      .offset(20);
    assert.equal(
      sqlite.compileSelect(q.state).sql,
      'select * from "users" order by "created_at" desc, "name" asc limit 10 offset 20',
    );
  });

  void it('compiles group by + having', () => {
    const q = builder()
      .from('orders')
      .select('user_id')
      .groupBy('user_id')
      .having('total', '>', 100);
    assert.equal(
      sqlite.compileSelect(q.state).sql,
      'select "user_id" from "orders" group by "user_id" having "total" > ?',
    );
  });

  void it('compiles selectRaw', () => {
    const q = builder().from('users').selectRaw('count(*) as total');
    assert.equal(sqlite.compileSelect(q.state).sql, 'select count(*) as total from "users"');
  });

  void it('rejects builder without from', () => {
    assert.throws(() => sqlite.compileSelect(builder().state));
  });
});

void describe('QueryBuilder + Grammar — INSERT', () => {
  void it('compiles a single insert', () => {
    const q = builder().from('users');
    const c = sqlite.compileInsert(q.state, [{ name: 'Mello', email: 'm@x.io' }]);
    assert.equal(c.sql, 'insert into "users" ("email", "name") values (?, ?)');
    assert.deepEqual(c.bindings, ['m@x.io', 'Mello']);
  });

  void it('compiles bulk insert with ragged rows', () => {
    const q = builder().from('users');
    const c = sqlite.compileInsert(q.state, [{ name: 'a', email: 'a@x.io' }, { name: 'b' }]);
    assert.equal(c.sql, 'insert into "users" ("email", "name") values (?, ?), (?, ?)');
    assert.deepEqual(c.bindings, ['a@x.io', 'a', null, 'b']);
  });

  void it('rejects empty insert', () => {
    const q = builder().from('users');
    assert.throws(() => sqlite.compileInsert(q.state, []));
    assert.throws(() => sqlite.compileInsert(q.state, [{}]));
  });
});

void describe('QueryBuilder + Grammar — UPDATE / DELETE', () => {
  void it('compiles update with where', () => {
    const q = builder().from('users').where('id', 1);
    const c = sqlite.compileUpdate(q.state, { name: 'New' });
    assert.equal(c.sql, 'update "users" set "name" = ? where "id" = ?');
    assert.deepEqual(c.bindings, ['New', 1]);
  });

  void it('compiles update with raw expression value', () => {
    const q = builder().from('users').where('id', 1);
    const c = sqlite.compileUpdate(q.state, { votes: raw('"votes" + ?', [1]) });
    assert.equal(c.sql, 'update "users" set "votes" = "votes" + ? where "id" = ?');
    assert.deepEqual(c.bindings, [1, 1]);
  });

  void it('compiles delete with where', () => {
    const q = builder().from('users').where('id', 1);
    const c = sqlite.compileDelete(q.state);
    assert.equal(c.sql, 'delete from "users" where "id" = ?');
    assert.deepEqual(c.bindings, [1]);
  });

  void it('rejects empty update', () => {
    const q = builder().from('users');
    assert.throws(() => sqlite.compileUpdate(q.state, {}));
  });
});

void describe('QueryBuilder + Grammar — EXISTS', () => {
  void it('wraps inner select in exists()', () => {
    const q = builder().from('users').where('id', 1);
    const c = sqlite.compileExists(q.state);
    assert.equal(
      c.sql,
      'select exists (select 1 from "users" where "id" = ? limit 1) as "exists_"',
    );
    assert.deepEqual(c.bindings, [1]);
  });
});
