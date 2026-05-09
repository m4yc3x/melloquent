import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { wrapIdentifier, wrapSegment } from '../../src/grammar/identifier.ts';

void describe('wrapSegment', () => {
  void it('wraps a simple segment', () => {
    assert.equal(wrapSegment('id', '"', '"'), '"id"');
  });

  void it('passes * through unchanged', () => {
    assert.equal(wrapSegment('*', '"', '"'), '*');
  });

  void it('doubles embedded quote chars', () => {
    assert.equal(wrapSegment('we"rd', '"', '"'), '"we""rd"');
    assert.equal(wrapSegment('we`rd', '`', '`'), '`we``rd`');
  });

  void it('rejects empty segments', () => {
    assert.throws(() => wrapSegment('', '"', '"'));
  });
});

void describe('wrapIdentifier', () => {
  void it('wraps a simple ident', () => {
    assert.equal(wrapIdentifier('users', '"', '"'), '"users"');
  });

  void it('wraps a dotted ident segment-by-segment', () => {
    assert.equal(wrapIdentifier('users.id', '"', '"'), '"users"."id"');
  });

  void it('keeps the table.* form', () => {
    assert.equal(wrapIdentifier('users.*', '"', '"'), '"users".*');
  });

  void it('handles aliasing with `as`', () => {
    assert.equal(wrapIdentifier('users as u', '"', '"'), '"users" as "u"');
    assert.equal(wrapIdentifier('users.id AS uid', '"', '"'), '"users"."id" as "uid"');
  });

  void it('uses backticks for mysql-style', () => {
    assert.equal(wrapIdentifier('users.id', '`', '`'), '`users`.`id`');
  });
});
