import type { AttributeMap } from '../../types.ts';

/**
 * Compute the set of attributes that have changed between `original` and
 * `current`. Used by `Model.save()` to issue a minimal UPDATE.
 *
 * Equality is `Object.is` for primitives plus a `getTime()` comparison for
 * Dates. Other reference types are compared by identity — this is consistent
 * with Eloquent: callers using `array` / `json` casts replace the value
 * entirely on mutation.
 */
export function diffAttributes(
  original: Readonly<AttributeMap>,
  current: Readonly<AttributeMap>,
): AttributeMap {
  const changes: AttributeMap = {};
  for (const key of Object.keys(current)) {
    const a = current[key];
    const b = Object.prototype.hasOwnProperty.call(original, key) ? original[key] : undefined;
    if (!equal(a, b)) {
      changes[key] = a ?? null;
    }
  }
  return changes;
}

function equal(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  if (a instanceof Uint8Array && b instanceof Uint8Array) {
    if (a.byteLength !== b.byteLength) return false;
    for (let i = 0; i < a.byteLength; i += 1) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }
  return false;
}
