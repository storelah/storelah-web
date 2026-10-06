/**
 * The session's readiness, for RPC methods registered before it exists (agent/main.ts registers them right after
 * joining the room, so a call made as soon as the agent appears is never answered "Method not supported at
 * destination"). Resolved with the handlers' dependencies once the session has started; failed if it never does.
 */
export type WaitResult<T> = { status: "ready"; value: T } | { status: "timeout" } | { status: "failed"; error: Error };

export class Readiness<T> {
  #value: { v: T } | null = null;
  #error: Error | null = null;
  #waiters = new Set<() => void>();
  /** When it became ready (Date.now()), or null. */
  readyAt: number | null = null;

  get ready(): boolean {
    return this.#value !== null;
  }

  resolve(value: T): void {
    if (this.#value || this.#error) return;
    this.#value = { v: value };
    this.readyAt = Date.now();
    this.#wake();
  }

  fail(error: Error): void {
    if (this.#value || this.#error) return;
    this.#error = error;
    this.#wake();
  }

  /** Waits up to `ms` for readiness (0: only checks). */
  wait(ms: number): Promise<WaitResult<T>> {
    const now = this.#now();
    if (now) return Promise.resolve(now);
    if (ms <= 0) return Promise.resolve({ status: "timeout" });
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.#waiters.delete(done);
        resolve(this.#now() ?? { status: "timeout" });
      };
      const timer = setTimeout(done, ms);
      this.#waiters.add(done);
    });
  }

  #now(): WaitResult<T> | null {
    if (this.#value) return { status: "ready", value: this.#value.v };
    if (this.#error) return { status: "failed", error: this.#error };
    return null;
  }

  #wake(): void {
    for (const w of [...this.#waiters]) w();
  }
}
