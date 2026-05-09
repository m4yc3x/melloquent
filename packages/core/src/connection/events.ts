/**
 * Lightweight event bus for Connection-level lifecycle events.
 *
 * Design: a tiny synchronous emitter, untyped per-event, but presented as a
 * typed surface via {@link ConnectionEvents}. We do not pull in a dependency
 * here (no `eventemitter3`, no `mitt`); 30 LoC is enough.
 */

export interface QueryExecutedEvent {
  readonly sql: string;
  readonly bindings: readonly unknown[];
  readonly durationMs: number;
}

export interface TransactionEvent {
  readonly savepoint: string | null;
}

export interface ConnectionEvents {
  readonly queryExecuted: QueryExecutedEvent;
  readonly transactionBegin: TransactionEvent;
  readonly transactionCommit: TransactionEvent;
  readonly transactionRollback: TransactionEvent;
}

type EventName = keyof ConnectionEvents;
type Listener<E extends EventName> = (payload: ConnectionEvents[E]) => void;

export class EventBus {
  private readonly listeners = new Map<EventName, Set<Listener<EventName>>>();

  public on<E extends EventName>(event: E, listener: Listener<E>): () => void {
    let set = this.listeners.get(event);
    if (set === undefined) {
      set = new Set();
      this.listeners.set(event, set);
    }
    const typedListener = listener as Listener<EventName>;
    set.add(typedListener);
    const target = set;
    return () => {
      target.delete(typedListener);
    };
  }

  public emit<E extends EventName>(event: E, payload: ConnectionEvents[E]): void {
    const set = this.listeners.get(event);
    if (set === undefined) return;
    for (const listener of set) {
      (listener as Listener<E>)(payload);
    }
  }
}
