import { ConnectionNotConfiguredError } from '../errors.ts';

import { Connection } from './Connection.ts';

import type { Driver, DriverConfig } from '../drivers/Driver.ts';

/**
 * Configuration for a single named connection. The driver factory is provided
 * by the consumer — typically by importing it from a driver package:
 *
 * ```ts
 * import { sqlite } from '@melloquent/sqlite';
 *
 * const m = new Manager({
 *   default: 'main',
 *   connections: { main: sqlite({ filename: 'app.sqlite' }) },
 * });
 * ```
 *
 * Driver packages export a small factory function (`sqlite()` etc.) that
 * returns `{ driver, config }`, decoupling the Manager from any particular
 * driver package.
 */
export interface ConnectionFactory {
  readonly driver: Driver;
  readonly config: DriverConfig;
}

export interface ManagerConfig {
  readonly default: string;
  readonly connections: Readonly<Record<string, ConnectionFactory>>;
}

/**
 * The "Capsule" — owns named Connections, gives them out lazily, and provides
 * a top-level `transaction` helper.
 *
 * Creating a Manager is cheap: no I/O happens until a Connection is first
 * used.
 */
export class Manager {
  private readonly config: ManagerConfig;
  private readonly cache = new Map<string, Connection>();
  private static current: Manager | undefined;

  public constructor(config: ManagerConfig) {
    if (config.connections[config.default] === undefined) {
      throw new ConnectionNotConfiguredError(config.default);
    }
    this.config = config;
  }

  /** Make this Manager available as the global default for `Manager.global()`. */
  public boot(): this {
    Manager.current = this;
    return this;
  }

  /** Retrieve the current global Manager set by `boot()`. */
  public static global(): Manager {
    if (Manager.current === undefined) {
      throw new Error(
        'No global Manager. Call `new Manager(config).boot()` once at startup, or pass a ' +
          'Manager explicitly to your models.',
      );
    }
    return Manager.current;
  }

  /** @internal — exposed for tests. */
  public static resetGlobal(): void {
    Manager.current = undefined;
  }

  /** Resolve a connection by name (defaults to the configured default). */
  public connection(name: string = this.config.default): Connection {
    const cached = this.cache.get(name);
    if (cached !== undefined) return cached;

    const factory = this.config.connections[name];
    if (factory === undefined) {
      throw new ConnectionNotConfiguredError(name);
    }
    const conn = new Connection(factory.driver, factory.config);
    this.cache.set(name, conn);
    return conn;
  }

  /** Run `fn` inside a transaction on the named (or default) connection. */
  public async transaction<T>(fn: (tx: Connection) => Promise<T>, name?: string): Promise<T> {
    return this.connection(name).transaction(fn);
  }

  /** Release every cached connection. Idempotent. */
  public async dispose(): Promise<void> {
    const conns = [...this.cache.values()];
    this.cache.clear();
    await Promise.all(conns.map((c) => c.release()));
  }
}
