/**
 * Identifier-quoting helpers. Pure functions, no class state.
 *
 * Each dialect picks the appropriate `quoteChar` and uses these helpers to
 * wrap raw identifiers safely. The "as" suffix style (`users as u`) is
 * recognised case-insensitively and re-emitted using the dialect's quoting.
 */

const AS_SPLIT = /\s+as\s+/i;

/**
 * Wrap a single segment (no dots) using the given open/close quote chars.
 * Doubles any embedded quote char so SQL injection through identifiers is
 * impossible.
 */
export function wrapSegment(segment: string, open: string, close: string): string {
  if (segment === '*') return '*';
  if (segment.length === 0) {
    throw new Error('Cannot wrap an empty identifier segment.');
  }
  // Double any close-quote inside the segment.
  const escaped = close.length > 0 ? segment.replaceAll(close, close + close) : segment;
  return open + escaped + close;
}

/**
 * Wrap a possibly-dotted, possibly-aliased identifier.
 *
 * `users.id`         → `"users"."id"`
 * `users as u`       → `"users" as "u"`
 * `users.id as uid`  → `"users"."id" as "uid"`
 * `*`                → `*`
 * `users.*`          → `"users".*`
 */
export function wrapIdentifier(identifier: string, open: string, close: string): string {
  // Handle alias: `<expr> as <alias>`
  const asParts = identifier.split(AS_SPLIT);
  if (asParts.length === 2) {
    const expr = asParts[0];
    const alias = asParts[1];
    if (expr === undefined || alias === undefined) {
      throw new Error(`Malformed identifier: ${identifier}`);
    }
    return `${wrapIdentifier(expr, open, close)} as ${wrapSegment(alias.trim(), open, close)}`;
  }
  if (asParts.length > 2) {
    throw new Error(`Identifier contains multiple ' as ' segments: ${identifier}`);
  }

  // Handle dotted segments
  if (identifier.includes('.')) {
    return identifier
      .split('.')
      .map((seg) => wrapSegment(seg.trim(), open, close))
      .join('.');
  }
  return wrapSegment(identifier.trim(), open, close);
}

/**
 * Default placeholder generators per dialect.
 */
export function placeholderQuestion(_index: number): string {
  return '?';
}

export function placeholderDollar(index: number): string {
  return `$${String(index + 1)}`;
}

export function placeholderAtP(index: number): string {
  return `@p${String(index)}`;
}
