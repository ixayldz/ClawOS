interface WorkerPoolJob<T> {
  traceId: string;
  enqueuedAtMs: number;
  run: () => Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
}

export interface ExecutionWorkerPoolConfig {
  initialWorkers?: number;
  minWorkers?: number;
  maxWorkers?: number;
  maxQueueSize?: number;
  autoscalingEnabled?: boolean;
  scaleUpAtQueueDepth?: number;
  scaleDownAtQueueDepth?: number;
  scaleStep?: number;
  scaleCooldownMs?: number;
}

export interface ExecutionWorkerPoolSnapshot {
  workers: number;
  minWorkers: number;
  maxWorkers: number;
  activeWorkers: number;
  queuedJobs: number;
  maxQueueSize: number;
  autoscalingEnabled: boolean;
  scaleUpAtQueueDepth: number;
  scaleDownAtQueueDepth: number;
  totalSubmitted: number;
  totalCompleted: number;
  totalRejected: number;
  peakQueueDepth: number;
  oldestQueuedAtMs?: number;
  lastScaleAtMs?: number;
}

export interface CloseAndDrainOptions {
  timeoutMs?: number;
  pollIntervalMs?: number;
}

export class ExecutionQueueFullError extends Error {
  constructor(public readonly snapshot: ExecutionWorkerPoolSnapshot) {
    super("Execution queue is full");
    this.name = "ExecutionQueueFullError";
  }
}

export class ExecutionPoolClosedError extends Error {
  constructor() {
    super("Execution worker pool is closed");
    this.name = "ExecutionPoolClosedError";
  }
}

interface NormalizedWorkerPoolConfig {
  initialWorkers: number;
  minWorkers: number;
  maxWorkers: number;
  maxQueueSize: number;
  autoscalingEnabled: boolean;
  scaleUpAtQueueDepth: number;
  scaleDownAtQueueDepth: number;
  scaleStep: number;
  scaleCooldownMs: number;
}

const DEFAULT_CONFIG: Required<ExecutionWorkerPoolConfig> = {
  initialWorkers: 2,
  minWorkers: 1,
  maxWorkers: 8,
  maxQueueSize: 256,
  autoscalingEnabled: true,
  scaleUpAtQueueDepth: 4,
  scaleDownAtQueueDepth: 1,
  scaleStep: 1,
  scaleCooldownMs: 500
};

function normalizePositiveInt(value: number | undefined, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }

  const normalized = Math.floor(value);
  if (normalized <= 0) {
    return fallback;
  }

  return normalized;
}

function normalizeNonNegativeInt(value: number | undefined, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }

  const normalized = Math.floor(value);
  if (normalized < 0) {
    return fallback;
  }

  return normalized;
}

function normalizeConfig(input: ExecutionWorkerPoolConfig): NormalizedWorkerPoolConfig {
  const minWorkers = normalizePositiveInt(input.minWorkers, DEFAULT_CONFIG.minWorkers);
  const maxWorkers = Math.max(
    minWorkers,
    normalizePositiveInt(input.maxWorkers, DEFAULT_CONFIG.maxWorkers)
  );
  const initialWorkers = Math.min(
    maxWorkers,
    Math.max(minWorkers, normalizePositiveInt(input.initialWorkers, DEFAULT_CONFIG.initialWorkers))
  );
  const maxQueueSize = normalizePositiveInt(input.maxQueueSize, DEFAULT_CONFIG.maxQueueSize);
  const scaleUpAtQueueDepth = normalizePositiveInt(
    input.scaleUpAtQueueDepth,
    DEFAULT_CONFIG.scaleUpAtQueueDepth
  );
  const scaleDownAtQueueDepth = Math.min(
    scaleUpAtQueueDepth,
    normalizeNonNegativeInt(input.scaleDownAtQueueDepth, DEFAULT_CONFIG.scaleDownAtQueueDepth)
  );
  const scaleStep = normalizePositiveInt(input.scaleStep, DEFAULT_CONFIG.scaleStep);
  const scaleCooldownMs = normalizeNonNegativeInt(
    input.scaleCooldownMs,
    DEFAULT_CONFIG.scaleCooldownMs
  );

  return {
    initialWorkers,
    minWorkers,
    maxWorkers,
    maxQueueSize,
    autoscalingEnabled: input.autoscalingEnabled ?? DEFAULT_CONFIG.autoscalingEnabled,
    scaleUpAtQueueDepth,
    scaleDownAtQueueDepth,
    scaleStep,
    scaleCooldownMs
  };
}

export class ExecutionWorkerPool {
  private readonly config: NormalizedWorkerPoolConfig;
  private readonly queue: Array<WorkerPoolJob<unknown>> = [];
  private workers: number;
  private activeWorkers = 0;
  private totalSubmitted = 0;
  private totalCompleted = 0;
  private totalRejected = 0;
  private peakQueueDepth = 0;
  private lastScaleAtMs: number | undefined;
  private closed = false;

  constructor(config: ExecutionWorkerPoolConfig = {}) {
    this.config = normalizeConfig(config);
    this.workers = this.config.initialWorkers;
  }

  submit<T>(traceId: string, run: () => Promise<T>): Promise<T> {
    if (this.closed) {
      throw new ExecutionPoolClosedError();
    }

    if (this.queue.length >= this.config.maxQueueSize) {
      this.totalRejected += 1;
      throw new ExecutionQueueFullError(this.snapshot());
    }

    this.totalSubmitted += 1;

    return new Promise<T>((resolve, reject) => {
      this.queue.push({
        traceId,
        enqueuedAtMs: Date.now(),
        run: run as () => Promise<unknown>,
        resolve: resolve as (value: unknown) => void,
        reject
      });
      this.peakQueueDepth = Math.max(this.peakQueueDepth, this.queue.length);
      this.autoscale();
      this.pump();
    });
  }

  close(): void {
    if (this.closed) {
      return;
    }

    this.closed = true;
    const pending = this.queue.splice(0);
    for (const job of pending) {
      job.reject(new ExecutionPoolClosedError());
    }
  }

  async closeAndDrain(options: CloseAndDrainOptions = {}): Promise<void> {
    this.close();

    const timeoutMs = options.timeoutMs ?? 30_000;
    const pollIntervalMs = options.pollIntervalMs ?? 10;
    const startedAtMs = Date.now();

    while (this.activeWorkers > 0 || this.queue.length > 0) {
      if (Date.now() - startedAtMs > timeoutMs) {
        break;
      }

      await new Promise((resolve) => {
        setTimeout(resolve, pollIntervalMs);
      });
    }
  }

  snapshot(): ExecutionWorkerPoolSnapshot {
    const oldestQueuedAtMs = this.queue[0]?.enqueuedAtMs;

    return {
      workers: this.workers,
      minWorkers: this.config.minWorkers,
      maxWorkers: this.config.maxWorkers,
      activeWorkers: this.activeWorkers,
      queuedJobs: this.queue.length,
      maxQueueSize: this.config.maxQueueSize,
      autoscalingEnabled: this.config.autoscalingEnabled,
      scaleUpAtQueueDepth: this.config.scaleUpAtQueueDepth,
      scaleDownAtQueueDepth: this.config.scaleDownAtQueueDepth,
      totalSubmitted: this.totalSubmitted,
      totalCompleted: this.totalCompleted,
      totalRejected: this.totalRejected,
      peakQueueDepth: this.peakQueueDepth,
      ...(typeof oldestQueuedAtMs === "number" ? { oldestQueuedAtMs } : {}),
      ...(typeof this.lastScaleAtMs === "number" ? { lastScaleAtMs: this.lastScaleAtMs } : {})
    };
  }

  private pump(): void {
    while (this.activeWorkers < this.workers && this.queue.length > 0) {
      const job = this.queue.shift();
      if (!job) {
        return;
      }

      this.activeWorkers += 1;
      void this.runJob(job);
    }
  }

  private async runJob(job: WorkerPoolJob<unknown>): Promise<void> {
    try {
      const result = await job.run();
      job.resolve(result);
    } catch (error) {
      job.reject(error);
    } finally {
      this.totalCompleted += 1;
      this.activeWorkers = Math.max(0, this.activeWorkers - 1);
      this.autoscale();
      this.pump();
    }
  }

  private autoscale(): void {
    if (!this.config.autoscalingEnabled || this.closed) {
      return;
    }

    const now = Date.now();
    if (
      typeof this.lastScaleAtMs === "number" &&
      now - this.lastScaleAtMs < this.config.scaleCooldownMs
    ) {
      return;
    }

    if (
      this.queue.length >= this.config.scaleUpAtQueueDepth &&
      this.workers < this.config.maxWorkers
    ) {
      this.workers = Math.min(this.config.maxWorkers, this.workers + this.config.scaleStep);
      this.lastScaleAtMs = now;
      return;
    }

    const shouldScaleDown =
      this.queue.length <= this.config.scaleDownAtQueueDepth &&
      this.activeWorkers < this.workers &&
      this.workers > this.config.minWorkers;

    if (shouldScaleDown) {
      this.workers = Math.max(this.config.minWorkers, this.workers - this.config.scaleStep);
      this.lastScaleAtMs = now;
    }
  }
}
