export type PollStepResult = 'ok' | 'retry' | 'stop';

export interface PollerOptions {
  intervalMs: number;
  maxBackoffMs?: number;
  jitterRatio?: number;
  randomFn?: () => number;
  fn: () => Promise<PollStepResult>;
  onError?: (err: Error) => void;
}

export class Poller {
  private timer: NodeJS.Timeout | null = null;
  private isRunning = false;
  private consecutiveFailures = 0;
  private readonly minIntervalMs: number;
  private readonly maxBackoffMs: number;
  private readonly jitterRatio: number;
  private readonly randomFn: () => number;

  constructor(private readonly options: PollerOptions) {
    this.minIntervalMs = Math.max(options.intervalMs, 100);
    this.maxBackoffMs = Math.max(options.maxBackoffMs ?? this.minIntervalMs * 8, this.minIntervalMs);
    this.jitterRatio = Math.min(Math.max(options.jitterRatio ?? 0.2, 0), 1);
    this.randomFn = options.randomFn ?? Math.random;
  }

  public start(): void {
    if (this.isRunning) return;
    this.isRunning = true;
    this.scheduleNext(this.minIntervalMs);
  }

  public startWithBackoff(): void {
    if (this.isRunning) return;
    this.isRunning = true;
    this.consecutiveFailures = 1;
    this.scheduleNext(this.computeBackoffDelayMs());
  }

  public stop(): void {
    this.isRunning = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  public getFailureCount(): number {
    return this.consecutiveFailures;
  }

  public computeBackoffDelayMs(): number {
    const expDelay = Math.min(
      this.minIntervalMs * Math.pow(2, this.consecutiveFailures),
      this.maxBackoffMs
    );
    const maxJitter = Math.min(1000, Math.round(expDelay * this.jitterRatio));
    const jitter = Math.round(this.randomFn() * maxJitter);
    return expDelay + jitter;
  }

  private scheduleNext(delayMs: number): void {
    if (!this.isRunning) return;
    this.timer = setTimeout(async () => {
      this.timer = null;
      if (!this.isRunning) return;

      let stepResult: PollStepResult = 'retry';
      try {
        stepResult = await this.options.fn();
      } catch (err) {
        if (this.options.onError && err instanceof Error) {
          this.options.onError(err);
        }
        stepResult = 'retry';
      }

      if (!this.isRunning || stepResult === 'stop') {
        this.stop();
        return;
      }

      if (stepResult === 'ok') {
        this.consecutiveFailures = 0;
        this.scheduleNext(this.minIntervalMs);
        return;
      }

      // Returned failure OR thrown failure both increment backoff
      this.consecutiveFailures++;
      this.scheduleNext(this.computeBackoffDelayMs());
    }, delayMs);

    if (typeof this.timer.unref === 'function') {
      this.timer.unref();
    }
  }
}
