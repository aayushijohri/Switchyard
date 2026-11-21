export interface PollerOptions {
  intervalMs: number;
  fn: () => Promise<boolean>; // returns false if permanent error (e.g. 401)
  onError?: (err: Error) => void;
}

export class Poller {
  private timer: NodeJS.Timeout | null = null;
  private isRunning = false;
  private consecutiveFailures = 0;
  private readonly minIntervalMs: number;

  constructor(private readonly options: PollerOptions) {
    this.minIntervalMs = Math.max(options.intervalMs, 5000);
  }

  public start(): void {
    if (this.isRunning) return;
    this.isRunning = true;
    this.scheduleNext(this.minIntervalMs);
  }

  public stop(): void {
    this.isRunning = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private scheduleNext(delayMs: number): void {
    if (!this.isRunning) return;
    this.timer = setTimeout(async () => {
      if (!this.isRunning) return;
      try {
        const keepGoing = await this.options.fn();
        if (!keepGoing) {
          this.stop();
          return;
        }
        this.consecutiveFailures = 0;
        this.scheduleNext(this.minIntervalMs);
      } catch (err) {
        this.consecutiveFailures++;
        if (this.options.onError && err instanceof Error) {
          this.options.onError(err);
        }
        // Exponential backoff with jitter: minInterval * 2^failures capped at minInterval * 8
        const backoff = Math.min(
          this.minIntervalMs * Math.pow(2, this.consecutiveFailures),
          this.minIntervalMs * 8
        );
        const jitter = Math.random() * 1000;
        this.scheduleNext(backoff + jitter);
      }
    }, delayMs);
  }
}
