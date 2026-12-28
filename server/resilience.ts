export type CircuitState = 'closed' | 'open' | 'half_open';

export interface CircuitBreakerOptions {
  name: string;
  failureThreshold?: number;
  resetTimeoutMs?: number;
}

export interface CircuitBreakerSnapshot {
  name: string;
  state: CircuitState;
  consecutive_failures: number;
  total_successes: number;
  total_failures: number;
  total_short_circuits: number;
  opened_at: string | null;
}

export class CircuitBreakerOpenError extends Error {
  readonly breakerName: string;
  constructor(name: string) {
    super(`Upstream service "${name}" is temporarily paused by circuit breaker.`);
    this.name = 'CircuitBreakerOpenError';
    this.breakerName = name;
  }
}

export class CircuitBreaker {
  readonly name: string;
  private readonly failureThreshold: number;
  private readonly resetTimeoutMs: number;
  private state: CircuitState = 'closed';
  private consecutiveFailures = 0;
  private totalSuccesses = 0;
  private totalFailures = 0;
  private totalShortCircuits = 0;
  private openedAtMs: number | null = null;
  private halfOpenInFlight = false;

  constructor(options: CircuitBreakerOptions) {
    this.name = options.name;
    this.failureThreshold = Math.max(1, options.failureThreshold ?? 4);
    this.resetTimeoutMs = Math.max(1000, options.resetTimeoutMs ?? 30_000);
  }

  getState(nowMs = Date.now()): CircuitState {
    if (this.state === 'open' && this.openedAtMs !== null && nowMs - this.openedAtMs >= this.resetTimeoutMs) {
      this.state = 'half_open';
      this.halfOpenInFlight = false;
    }
    return this.state;
  }

  canExecute(nowMs = Date.now()): boolean {
    const current = this.getState(nowMs);
    if (current === 'closed') return true;
    if (current === 'open') return false;
    if (this.halfOpenInFlight) return false;
    this.halfOpenInFlight = true;
    return true;
  }

  recordSuccess(): void {
    this.totalSuccesses += 1;
    this.consecutiveFailures = 0;
    this.state = 'closed';
    this.openedAtMs = null;
    this.halfOpenInFlight = false;
  }

  recordFailure(nowMs = Date.now()): void {
    this.totalFailures += 1;
    this.consecutiveFailures += 1;
    this.halfOpenInFlight = false;

    if (this.state === 'half_open' || this.consecutiveFailures >= this.failureThreshold) {
      this.state = 'open';
      this.openedAtMs = nowMs;
    }
  }

  async execute<T>(fn: () => Promise<T>, nowFn: () => number = Date.now): Promise<T> {
    if (!this.canExecute(nowFn())) {
      this.totalShortCircuits += 1;
      throw new CircuitBreakerOpenError(this.name);
    }
    try {
      const result = await fn();
      this.recordSuccess();
      return result;
    } catch (err) {
      this.recordFailure(nowFn());
      throw err;
    }
  }

  getSnapshot(): CircuitBreakerSnapshot {
    return {
      name: this.name,
      state: this.getState(),
      consecutive_failures: this.consecutiveFailures,
      total_successes: this.totalSuccesses,
      total_failures: this.totalFailures,
      total_short_circuits: this.totalShortCircuits,
      opened_at: this.openedAtMs ? new Date(this.openedAtMs).toISOString() : null,
    };
  }
}

export function fetchWithTimeout(
  input: string | URL,
  init: RequestInit = {},
  timeoutMs = 8000
): Promise<Response> {
  const boundedTimeout = Math.max(100, Math.min(60_000, Math.floor(timeoutMs)));
  const timeoutSignal = AbortSignal.timeout(boundedTimeout);
  const signal =
    init.signal && typeof AbortSignal.any === 'function'
      ? AbortSignal.any([init.signal, timeoutSignal])
      : init.signal || timeoutSignal;

  return fetch(input, {
    ...init,
    signal,
  });
}

const breakerRegistry = new Map<string, CircuitBreaker>();

export function getCircuitBreaker(
  name: string,
  options: Omit<CircuitBreakerOptions, 'name'> = {}
): CircuitBreaker {
  const existing = breakerRegistry.get(name);
  if (existing) return existing;
  const created = new CircuitBreaker({ name, ...options });
  breakerRegistry.set(name, created);
  return created;
}

export function listCircuitBreakerSnapshots(): CircuitBreakerSnapshot[] {
  return Array.from(breakerRegistry.values()).map((b) => b.getSnapshot());
}

export const fxRatesBreaker = getCircuitBreaker('fx-rates', { failureThreshold: 3, resetTimeoutMs: 60_000 });
export const emailProviderBreaker = getCircuitBreaker('email-provider', { failureThreshold: 4, resetTimeoutMs: 30_000 });
export const geminiApiBreaker = getCircuitBreaker('gemini-api', { failureThreshold: 4, resetTimeoutMs: 30_000 });
