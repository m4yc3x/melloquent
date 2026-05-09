import { CastError } from '../../errors.ts';

import type { Binding } from '../../types.ts';

/**
 * The set of cast types supported in Phase 1.
 *
 * - `string`/`number`/`boolean`/`int`/`float` — primitive coercions
 * - `bigint`                                  — preserve precision
 * - `date`/`datetime`                         — ISO-8601 strings ↔ `Date`
 * - `json`                                    — JSON text ↔ parsed object
 * - `array`                                   — JSON text ↔ parsed array
 *
 * More cast types (enum, decimal, encrypted, AsCollection) ship in later phases.
 */
export type CastType =
  | 'string'
  | 'number'
  | 'int'
  | 'float'
  | 'boolean'
  | 'bigint'
  | 'date'
  | 'datetime'
  | 'json'
  | 'array';

/** Cast a value coming OUT of the database into its in-memory representation. */
export function castFromDb(
  type: CastType,
  raw: Binding,
  modelName: string,
  attribute: string,
): unknown {
  if (raw === null) return null;
  switch (type) {
    case 'string':
      return typeof raw === 'string' ? raw : String(raw);
    case 'number':
    case 'float':
      return typeof raw === 'number' ? raw : Number(raw);
    case 'int': {
      if (typeof raw === 'number') return Math.trunc(raw);
      if (typeof raw === 'bigint') return Number(raw);
      const n = Number(raw);
      if (!Number.isFinite(n)) {
        throw new CastError(modelName, attribute, type, `value ${String(raw)} is not finite`);
      }
      return Math.trunc(n);
    }
    case 'bigint': {
      if (typeof raw === 'bigint') return raw;
      if (typeof raw === 'number' && Number.isInteger(raw)) return BigInt(raw);
      if (typeof raw === 'string') return BigInt(raw);
      throw new CastError(modelName, attribute, type, `cannot convert to bigint`);
    }
    case 'boolean':
      if (typeof raw === 'boolean') return raw;
      if (typeof raw === 'number') return raw !== 0;
      if (typeof raw === 'bigint') return raw !== 0n;
      if (typeof raw === 'string')
        return raw === '1' || raw.toLowerCase() === 'true' || raw === 't';
      return Boolean(raw);
    case 'date':
    case 'datetime': {
      if (raw instanceof Date) return raw;
      if (typeof raw === 'number') return new Date(raw);
      if (typeof raw === 'bigint') return new Date(Number(raw));
      if (typeof raw === 'string') {
        const d = new Date(raw);
        if (Number.isNaN(d.getTime())) {
          throw new CastError(modelName, attribute, type, `unparseable date: ${raw}`);
        }
        return d;
      }
      throw new CastError(modelName, attribute, type, `cannot convert to Date`);
    }
    case 'json':
    case 'array': {
      if (typeof raw === 'string') {
        try {
          return JSON.parse(raw) as unknown;
        } catch (e) {
          throw new CastError(modelName, attribute, type, (e as Error).message);
        }
      }
      // Already parsed (some drivers do JSON natively)
      return raw;
    }
    default: {
      const _exhaustive: never = type;
      throw new CastError(modelName, attribute, String(_exhaustive), 'unknown cast type');
    }
  }
}

/** Cast a value going INTO the database — accepts the in-memory form. */
export function castToDb(
  type: CastType,
  value: unknown,
  modelName: string,
  attribute: string,
): Binding {
  if (value === null || value === undefined) return null;
  switch (type) {
    case 'string': {
      if (typeof value === 'string') return value;
      if (typeof value === 'number' || typeof value === 'bigint' || typeof value === 'boolean') {
        return String(value);
      }
      // For objects, JSON-encode rather than dump '[object Object]'.
      return JSON.stringify(value);
    }
    case 'number':
    case 'float':
    case 'int': {
      const n = typeof value === 'number' ? value : Number(value);
      if (!Number.isFinite(n)) {
        throw new CastError(modelName, attribute, type, `non-finite number`);
      }
      return type === 'int' ? Math.trunc(n) : n;
    }
    case 'bigint':
      if (typeof value === 'bigint') return value;
      if (typeof value === 'number' && Number.isInteger(value)) return BigInt(value);
      if (typeof value === 'string') return BigInt(value);
      throw new CastError(modelName, attribute, type, 'cannot convert to bigint');
    case 'boolean':
      return Boolean(value);
    case 'date':
    case 'datetime': {
      if (value instanceof Date) return value;
      if (typeof value === 'string') {
        const d = new Date(value);
        if (Number.isNaN(d.getTime())) {
          throw new CastError(modelName, attribute, type, `unparseable date`);
        }
        return d;
      }
      if (typeof value === 'number') return new Date(value);
      throw new CastError(modelName, attribute, type, 'cannot convert to Date');
    }
    case 'json':
    case 'array':
      return JSON.stringify(value);
    default: {
      const _exhaustive: never = type;
      throw new CastError(modelName, attribute, String(_exhaustive), 'unknown cast type');
    }
  }
}
