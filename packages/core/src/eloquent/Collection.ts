import type { Model } from './Model.ts';

/**
 * A typed array of Model instances with a small set of Eloquent-style
 * helpers. Implemented as a frozen wrapper around a real `Array<T>`, so
 * iteration and indexing work without surprises and the result is `JSON.stringify`-able.
 *
 * Phase 1 surface kept intentionally tight — the most commonly needed
 * helpers. More land in later phases (groupBy, partition, keyBy, …).
 */
export class Collection<T extends Model> implements Iterable<T> {
  public readonly items: readonly T[];

  public constructor(items: readonly T[] = []) {
    this.items = items;
  }

  public [Symbol.iterator](): IterableIterator<T> {
    return this.items[Symbol.iterator]();
  }

  public get length(): number {
    return this.items.length;
  }

  public isEmpty(): boolean {
    return this.items.length === 0;
  }

  public first(): T | null {
    return this.items[0] ?? null;
  }

  public last(): T | null {
    return this.items[this.items.length - 1] ?? null;
  }

  public at(index: number): T | null {
    return this.items[index] ?? null;
  }

  public map<U>(fn: (item: T, index: number) => U): U[] {
    return this.items.map((item, i) => fn(item, i));
  }

  public filter(fn: (item: T, index: number) => boolean): Collection<T> {
    return new Collection<T>(this.items.filter((item, i) => fn(item, i)));
  }

  public find(fn: (item: T, index: number) => boolean): T | null {
    return this.items.find((item, i) => fn(item, i)) ?? null;
  }

  public pluck(key: string): unknown[] {
    return this.items.map((m) => m.getAttribute(key));
  }

  public toArray(): T[] {
    return [...this.items];
  }

  public toJSON(): Record<string, unknown>[] {
    return this.items.map((m) => m.toJSON());
  }
}
