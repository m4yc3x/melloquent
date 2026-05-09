import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { Manager, Model } from '@melloquent/core';

import { sqlite } from '../../src/index.ts';

class User extends Model {
  public static override readonly table = 'users';
  public static override readonly fillable = ['name', 'email', 'is_active'] as const;
  public static override readonly casts = { is_active: 'boolean' } as const;
}

void describe('SQLite — Model end-to-end', () => {
  let manager: Manager;

  beforeEach(async () => {
    manager = new Manager({
      default: 'main',
      connections: { main: sqlite({ filename: ':memory:' }) },
    });
    manager.boot();

    const conn = manager.connection();
    await conn.statement(
      `CREATE TABLE users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT,
        updated_at TEXT
      )`,
    );
  });

  afterEach(async () => {
    await manager.dispose();
    Manager.resetGlobal();
  });

  void it('creates a row and assigns the auto-increment id', async () => {
    const u = await User.create({ name: 'Alice', email: 'a@x.io' });
    assert.ok(u.exists);
    const id = u.getKey();
    assert.equal(typeof id === 'number' || typeof id === 'bigint', true);
    assert.ok(Number(id) > 0);
  });

  void it('finds and reads attributes back', async () => {
    const created = await User.create({ name: 'Bob', email: 'b@x.io', is_active: true });
    const found = await User.find(created.getKey());
    assert.notEqual(found, null);
    assert.equal(found!.getAttribute<string>('name'), 'Bob');
    assert.equal(found!.getAttribute<boolean>('is_active'), true);
  });

  void it('updates dirty attributes only', async () => {
    const u = await User.create({ name: 'Carol', email: 'c@x.io' });
    u.setAttribute('name', 'Caroline');
    await u.save();

    const reread = await User.findOrFail(u.getKey());
    assert.equal(reread.getAttribute<string>('name'), 'Caroline');
    assert.equal(reread.getAttribute<string>('email'), 'c@x.io');
  });

  void it('deletes a row', async () => {
    const u = await User.create({ name: 'Dan', email: 'd@x.io' });
    const affected = await u.delete();
    assert.equal(affected, 1);
    assert.equal(await User.find(u.getKey()), null);
  });

  void it('rolls back on transaction error', async () => {
    const conn = manager.connection();
    await assert.rejects(
      conn.transaction(async () => {
        await User.create({ name: 'will-rollback', email: 'r@x.io' });
        throw new Error('boom');
      }),
      /boom/,
    );
    const found = await User.query().where('email', 'r@x.io').first();
    assert.equal(found, null);
  });

  void it('counts and filters via the query builder', async () => {
    await User.create({ name: 'A', email: 'a1@x.io', is_active: true });
    await User.create({ name: 'B', email: 'b1@x.io', is_active: false });
    await User.create({ name: 'C', email: 'c1@x.io', is_active: true });

    assert.equal(await User.query().count(), 3);
    assert.equal(await User.query().where('is_active', true).count(), 2);

    const actives = await User.query().where('is_active', true).orderBy('email').get();
    assert.equal(actives.length, 2);
    assert.equal(actives[0]!.getAttribute<string>('email'), 'a1@x.io');
  });

  void it('round-trips Date casts', async () => {
    class Event extends Model {
      public static override readonly table = 'events';
      public static override readonly fillable = ['name', 'happens_at'] as const;
      public static override readonly casts = { happens_at: 'datetime' } as const;
    }

    const conn = manager.connection();
    await conn.statement(
      `CREATE TABLE events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        happens_at TEXT,
        created_at TEXT,
        updated_at TEXT
      )`,
    );

    const at = new Date('2026-05-08T12:34:56.000Z');
    const e = await Event.create({ name: 'launch', happens_at: at });
    const reread = await Event.findOrFail(e.getKey());
    const back = reread.getAttribute<Date>('happens_at');
    assert.ok(back instanceof Date);
    assert.equal(back.toISOString(), at.toISOString());
  });
});
