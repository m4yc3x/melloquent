/**
 * A minimal end-to-end example: boot a manager, create a table by hand
 * (Phase 2 will replace this with the migration runner), insert some users,
 * read them back via the fluent API, and dump JSON.
 *
 * Run with:  pnpm --filter blog-sqlite-example start
 */

import { Manager, Model } from '@melloquent/core';
import { sqlite } from '@melloquent/sqlite';

class User extends Model {
  public static override readonly table = 'users';
  public static override readonly fillable = ['name', 'email', 'is_active'] as const;
  public static override readonly casts = { is_active: 'boolean' } as const;
}

const db = new Manager({
  default: 'main',
  connections: { main: sqlite({ filename: ':memory:' }) },
}).boot();

const conn = db.connection();

// Schema bootstrap (will move into a migration in Phase 2).
await conn.statement(`
  CREATE TABLE users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT,
    updated_at TEXT
  )
`);

// Inserts inside a transaction.
await db.transaction(async () => {
  await User.create({ name: 'Alice', email: 'a@x.io', is_active: true });
  await User.create({ name: 'Bob', email: 'b@x.io', is_active: false });
  await User.create({ name: 'Carol', email: 'c@x.io', is_active: true });
});

// Query via the fluent API.
const actives = await User.query().where('is_active', true).orderBy('name').get();

console.log('Active users:');
for (const u of actives) {
  console.log(' -', u.toJSON());
}

console.log('Total users:', await User.query().count());

await db.dispose();
