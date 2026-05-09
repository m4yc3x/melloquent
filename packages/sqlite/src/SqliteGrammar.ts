import { type Compiled, type Dialect, Grammar, placeholderQuestion } from '@melloquent/core';

/**
 * SQLite grammar.
 *
 * - Identifiers wrapped with double quotes
 * - Positional placeholders are `?`
 * - TRUNCATE is not native — emit `DELETE FROM table; DELETE FROM sqlite_sequence WHERE name = ?`
 * - INSERT-with-id uses the driver's `lastInsertRowid` (no SQL change)
 */
export class SqliteGrammar extends Grammar {
  public override readonly dialect: Dialect = 'sqlite';
  protected override readonly openQuote = '"';
  protected override readonly closeQuote = '"';

  public override parameter(_index: number): string {
    return placeholderQuestion(_index);
  }

  public override compileTruncate(table: string): Compiled[] {
    return [
      {
        sql: `delete from ${this.wrapTable(table)}`,
        bindings: [],
      },
      {
        sql: `delete from ${this.wrap('sqlite_sequence')} where ${this.wrap('name')} = ?`,
        bindings: [table],
      },
    ];
  }
}
