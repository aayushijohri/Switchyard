export interface EvaluatedFlagEntry {
  value: unknown;
  variant: string;
  reason: unknown;
}

export interface SwitchyardSessionState {
  isReady: boolean;
  isLoading: boolean;
  isStale: boolean;
  error: Error | null;
  version: number | null;
  contextKey: string;
  flags: Record<string, EvaluatedFlagEntry>;
}

export interface SwitchyardSessionOptions {
  clientKey: string;
  baseUrl?: string;
  context?: Record<string, unknown>;
  pollIntervalMs?: number;
  requestTimeoutMs?: number;
}

/**
 * Produces a deterministic canonical string for an evaluation context regardless of property insertion order.
 */
export function canonicalContextKey(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalContextKey(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys
    .filter((k) => obj[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalContextKey(obj[k])}`)
    .join(',')}}`;
}

export class SwitchyardBrowserSession {
  private clientKey: string;
  private baseUrl: string;
  private context: Record<string, unknown>;
  private pollIntervalMs: number;
  private requestTimeoutMs: number;

  private generation = 0;
  private activeAbortController: AbortController | null = null;
  private inFlightPromise: Promise<void> | null = null;
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private pollingEnabled = false;
  private pendingFollowupPoll = false;
  private consecutiveFailures = 0;
  private destroyed = false;
  private listeners = new Set<() => void>();

  private state: SwitchyardSessionState;

  constructor(options: SwitchyardSessionOptions) {
    this.clientKey = options.clientKey;
    this.baseUrl = (options.baseUrl || 'http://localhost:4000').replace(/\/$/, '');
    this.context = options.context ?? {};
    this.pollIntervalMs = Math.max(options.pollIntervalMs ?? 30000, 1000);
    this.requestTimeoutMs = options.requestTimeoutMs ?? 5000;

    this.state = {
      isReady: false,
      isLoading: Boolean(this.clientKey),
      isStale: false,
      error: null,
      version: null,
      contextKey: canonicalContextKey(this.context),
      flags: {},
    };
  }

  public getSnapshot = (): SwitchyardSessionState => {
    return this.state;
  };

  public subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private clearTimer(): void {
    if (this.pollTimer !== null) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private abortCurrentRequest(): void {
    if (this.activeAbortController) {
      this.activeAbortController.abort();
      this.activeAbortController = null;
    }
    this.inFlightPromise = null;
  }

  public isDestroyed(): boolean {
    return this.destroyed;
  }

  public start(): void {
    if (this.destroyed) return;
    this.pollingEnabled = true;
    void this.fetchCurrentContext(true);
  }

  /**
   * Updates clientKey, baseUrl, or context. Immediately clears previous-user flags when
   * clientKey or context changes so stale user values can never leak into a new user's session.
   */
  public updateConfig(next: SwitchyardSessionOptions): void {
    if (this.destroyed) return;

    const nextBase = (next.baseUrl || 'http://localhost:4000').replace(/\/$/, '');
    const nextCtx = next.context ?? {};
    const nextContextKey = canonicalContextKey(nextCtx);
    const nextPollMs = Math.max(next.pollIntervalMs ?? 30000, 1000);
    const nextTimeoutMs = next.requestTimeoutMs ?? 5000;

    const identityChanged =
      next.clientKey !== this.clientKey ||
      nextBase !== this.baseUrl ||
      nextContextKey !== this.state.contextKey;

    this.clientKey = next.clientKey;
    this.baseUrl = nextBase;
    this.context = nextCtx;
    this.pollIntervalMs = nextPollMs;
    this.requestTimeoutMs = nextTimeoutMs;

    if (!identityChanged) {
      return;
    }

    this.generation++;
    this.consecutiveFailures = 0;
    this.clearTimer();
    this.abortCurrentRequest();

    // Immediately wipe previous context's flags so the new context starts clean
    this.state = {
      isReady: false,
      isLoading: Boolean(this.clientKey),
      isStale: false,
      error: null,
      version: null,
      contextKey: nextContextKey,
      flags: {},
    };
    this.emit();

    void this.fetchCurrentContext(true);
  }

  public async refresh(): Promise<void> {
    if (this.destroyed) return;
    if (this.inFlightPromise) {
      return this.inFlightPromise;
    }
    return this.fetchCurrentContext(false);
  }

  private computeNextPollDelayMs(): number {
    if (this.consecutiveFailures <= 0) {
      return this.pollIntervalMs;
    }
    const maxBackoff = Math.max(this.pollIntervalMs * 8, 60_000);
    return Math.min(this.pollIntervalMs * Math.pow(2, this.consecutiveFailures - 1), maxBackoff);
  }

  private scheduleNextPoll(expectedGeneration: number): void {
    this.clearTimer();
    if (this.destroyed || expectedGeneration !== this.generation || !this.clientKey) {
      return;
    }
    const delayMs = this.computeNextPollDelayMs();
    this.pollTimer = setTimeout(() => {
      this.pollTimer = null;
      if (this.destroyed || expectedGeneration !== this.generation) return;
      void this.fetchCurrentContext(true);
    }, delayMs);
  }

  private fetchCurrentContext(scheduleFollowup: boolean): Promise<void> {
    if (this.destroyed || !this.clientKey) {
      this.state = {
        ...this.state,
        isLoading: false,
        error: !this.clientKey ? new Error('Missing Switchyard clientKey') : null,
      };
      this.emit();
      return Promise.resolve();
    }

    // Prevent overlapping polling requests for the same generation while preserving scheduled polling
    if (this.inFlightPromise) {
      if (scheduleFollowup || this.pollingEnabled) {
        this.pendingFollowupPoll = true;
      }
      return this.inFlightPromise;
    }

    const requestGeneration = this.generation;
    const requestContextKey = this.state.contextKey;
    const requestContext = this.context;

    const controller = new AbortController();
    this.activeAbortController = controller;
    const timeoutId = setTimeout(() => controller.abort(), this.requestTimeoutMs);

    const run = (async () => {
      try {
        const res = await fetch(`${this.baseUrl}/sdk/v1/evaluate`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.clientKey}`,
          },
          body: JSON.stringify({ context: requestContext }),
          signal: controller.signal,
        });

        if (this.destroyed || requestGeneration !== this.generation || requestContextKey !== this.state.contextKey) {
          return;
        }

        if (!res.ok) {
          throw new Error(`Switchyard evaluation failed: HTTP ${res.status}`);
        }

        const data = (await res.json()) as {
          version?: number;
          stale?: boolean;
          flags?: Record<string, EvaluatedFlagEntry>;
        };

        if (this.destroyed || requestGeneration !== this.generation || requestContextKey !== this.state.contextKey) {
          return;
        }

        if (!data || typeof data.flags !== 'object' || data.flags === null) {
          throw new Error('Malformed evaluation response from Switchyard API');
        }

        this.consecutiveFailures = 0;
        this.state = {
          isReady: true,
          isLoading: false,
          isStale: Boolean(data.stale),
          error: null,
          version: typeof data.version === 'number' ? data.version : this.state.version,
          contextKey: requestContextKey,
          flags: data.flags,
        };
        this.emit();
      } catch (err: unknown) {
        if (this.destroyed || requestGeneration !== this.generation || requestContextKey !== this.state.contextKey) {
          return;
        }
        this.consecutiveFailures++;
        if (controller.signal.aborted && err instanceof Error && err.name === 'AbortError') {
          const timeoutErr = new Error('Switchyard evaluation request timed out or aborted');
          this.state = {
            ...this.state,
            isLoading: false,
            isStale: this.state.isReady,
            error: timeoutErr,
          };
          this.emit();
          return;
        }

        const error = err instanceof Error ? err : new Error(String(err));
        this.state = {
          ...this.state,
          isLoading: false,
          isStale: this.state.isReady,
          error,
        };
        this.emit();
      } finally {
        clearTimeout(timeoutId);
        if (this.activeAbortController === controller) {
          this.activeAbortController = null;
        }
        if (requestGeneration === this.generation) {
          const shouldFollowup = scheduleFollowup || this.pendingFollowupPoll || this.pollingEnabled;
          this.inFlightPromise = null;
          this.pendingFollowupPoll = false;
          if (shouldFollowup && !this.destroyed) {
            this.scheduleNextPoll(requestGeneration);
          }
        }
      }
    })();

    this.inFlightPromise = run;
    return run;
  }

  public destroy(): void {
    this.destroyed = true;
    this.pollingEnabled = false;
    this.pendingFollowupPoll = false;
    this.generation++;
    this.consecutiveFailures = 0;
    this.clearTimer();
    this.abortCurrentRequest();
    this.listeners.clear();
  }
}
