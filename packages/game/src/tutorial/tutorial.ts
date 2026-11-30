export type TutorialResult = boolean | number;
/** A fresh evaluator is created on every visit, including replay and direct seeking. */
export type TutorialAction<Context> = {
  label: string;
  /** Optional ordered objectives, displayed by presenters as the action progresses. */
  stages?: readonly string[];
  create: (context: Context) => (seconds: number) => TutorialResult;
};
export type TutorialVisit<Context> = {
  step: TutorialStep<Context>;
  index: number;
  signal: AbortSignal;
};
export type TutorialSetup<Context> = (
  context: Context,
  visit: TutorialVisit<Context>,
) => void | (() => void) | Promise<void | (() => void)>;
export type TutorialStep<Context> = {
  id: string;
  title: string;
  body: string;
  keys?: readonly string[];
  action?: TutorialAction<Context>;
  /** Text-only steps wait for Continue unless a duration is supplied. */
  duration?: number;
  onBeforeStep?: TutorialSetup<Context>;
};
export type TutorialPhase =
  | 'idle'
  | 'leaving'
  | 'preparing'
  | 'entering'
  | 'active'
  | 'completed'
  | 'complete'
  | 'error'
  | 'disposed';
export type TutorialSnapshot = {
  index: number;
  phase: TutorialPhase;
  progress: number;
  opacity: number;
  elapsed: number;
  results: readonly ('pending' | 'completed' | 'skipped')[];
  error: string | null;
};
export type TutorialOptions<Context> = {
  context: Context;
  steps: readonly TutorialStep<Context>[];
  onBeforeStep?: TutorialSetup<Context>;
  onChange?: (state: TutorialSnapshot) => void;
  onComplete?: () => void;
  fadeSeconds?: number;
};

/** Simulation-clock sequencer. No React, DOM world, keyboard, or rendering dependency. */
export class Tutorial<Context> {
  readonly steps: readonly TutorialStep<Context>[];
  private state: TutorialSnapshot;
  private target = 0;
  private evaluator?: (seconds: number) => TutorialResult;
  private controller?: AbortController;
  private cleanups: (() => void)[] = [];
  private reported = '';
  constructor(private options: TutorialOptions<Context>) {
    const ids = new Set<string>();
    for (const step of options.steps) {
      if (!step.id || ids.has(step.id)) throw Error('Tutorial steps need unique IDs');
      if (step.duration !== undefined && (!Number.isFinite(step.duration) || step.duration <= 0))
        throw Error('Tutorial duration must be positive');
      ids.add(step.id);
    }
    if (!ids.size) throw Error('A tutorial needs at least one step');
    for (const value of [options.fadeSeconds])
      if (value !== undefined && (!Number.isFinite(value) || value < 0))
        throw Error('Tutorial transition times must be non-negative');
    this.steps = [...options.steps];
    this.state = {
      index: 0,
      phase: 'idle',
      progress: 0,
      opacity: 0,
      elapsed: 0,
      results: this.steps.map(() => 'pending'),
      error: null,
    };
  }
  get snapshot(): TutorialSnapshot {
    return { ...this.state, results: [...this.state.results] };
  }
  get step() {
    return this.steps[this.state.index];
  }
  start(index = 0) {
    this.goTo(index);
  }
  goTo(index: number) {
    if (this.state.phase === 'disposed') return;
    if (!Number.isInteger(index) || index < 0 || index >= this.steps.length)
      throw RangeError('Tutorial step is out of range');
    this.target = index;
    this.controller?.abort();
    this.evaluator = undefined;
    this.state.phase = 'leaving';
    this.state.error = null;
    this.report();
  }
  continue() {
    if (this.state.phase === 'completed') this.next();
    else if (this.state.phase === 'active' && !this.step.action) {
      this.record('completed');
      this.next();
    }
  }
  skip() {
    if (this.state.phase === 'active') {
      this.record('skipped');
      this.next();
    }
  }
  restart() {
    this.state.results = this.steps.map(() => 'pending');
    this.goTo(0);
  }
  private record(result: 'completed' | 'skipped') {
    const results = [...this.state.results];
    results[this.state.index] = result;
    this.state.results = results;
    this.state.progress = result === 'completed' ? 1 : this.state.progress;
    this.evaluator = undefined;
  }
  private finish() {
    this.record('completed');
    this.state.phase = 'completed';
    this.report();
  }
  private next() {
    try {
      if (this.state.index + 1 < this.steps.length) this.goTo(this.state.index + 1);
      else {
        this.cleanup();
        this.state.phase = 'complete';
        this.options.onComplete?.();
        this.report();
      }
    } catch (error) {
      this.fail(error);
    }
  }
  private cleanup() {
    this.controller?.abort();
    const cleanups = this.cleanups.splice(0).reverse();
    let failure: unknown;
    for (const cleanup of cleanups) {
      try {
        cleanup();
      } catch (error) {
        failure ??= error;
      }
    }
    if (failure) throw failure;
  }
  private fail(error: unknown) {
    this.state.error = error instanceof Error ? error.message : String(error);
    this.state.phase = 'error';
    this.state.opacity = 0;
    this.evaluator = undefined;
    this.report();
  }
  private async prepare() {
    let visitController: AbortController | undefined;
    try {
      this.cleanup();
      this.state.index = this.target;
      this.state.progress = 0;
      this.state.elapsed = 0;
      this.state.phase = 'preparing';
      const controller = new AbortController();
      visitController = controller;
      this.controller = controller;
      const visit = { step: this.step, index: this.state.index, signal: controller.signal };
      this.report();
      for (const hook of [this.options.onBeforeStep, this.step.onBeforeStep]) {
        const cleanup = await hook?.(this.options.context, visit);
        if (controller.signal.aborted) {
          cleanup?.();
          return;
        }
        if (cleanup) this.cleanups.push(cleanup);
      }
      this.evaluator = this.step.action?.create(this.options.context);
      this.state.phase = 'entering';
      this.report();
    } catch (error) {
      if (!visitController?.signal.aborted) this.fail(error);
    }
  }
  /** Call after physics. Pausing the host also pauses durations and fades. */
  update(seconds: number) {
    if (!Number.isFinite(seconds) || seconds <= 0) return;
    const fade = Math.max(0.001, this.options.fadeSeconds ?? 0.4);
    try {
      switch (this.state.phase) {
        case 'leaving':
          this.state.opacity = Math.max(0, this.state.opacity - seconds / fade);
          if (this.state.opacity === 0) void this.prepare();
          break;
        case 'entering':
          this.state.opacity = Math.min(1, this.state.opacity + seconds / fade);
          if (this.state.opacity === 1) this.state.phase = 'active';
          break;
        case 'active': {
          this.state.elapsed += seconds;
          const result = this.evaluator?.(seconds);
          if (result !== undefined) {
            if (typeof result === 'number' && !Number.isFinite(result))
              throw Error('Tutorial action returned non-finite progress');
            this.state.progress =
              typeof result === 'boolean' ? Number(result) : Math.max(0, Math.min(1, result));
            if (result === true || this.state.progress >= 1) this.finish();
          } else if (this.step.duration !== undefined) {
            this.state.progress = Math.min(1, this.state.elapsed / this.step.duration);
            if (this.state.progress >= 1) this.finish();
          }
          break;
        }
      }
    } catch (error) {
      this.fail(error);
    }
    this.report();
  }
  private report() {
    // Hosts receive useful progress, not 120 React renders per second.
    const key = `${this.state.index}:${this.state.phase}:${Math.floor(this.state.progress * 100)}:${this.state.results.join()}:${this.state.error}`;
    if (key === this.reported) return;
    this.reported = key;
    this.options.onChange?.(this.snapshot);
  }
  dispose() {
    if (this.state.phase === 'disposed') return;
    try {
      this.cleanup();
    } finally {
      this.evaluator = undefined;
      this.state.phase = 'disposed';
    }
  }
}

/** Accumulate actual simulated time satisfying a condition; optionally require one continuous hold. */
export function holdFor<Context>(
  label: string,
  duration: number,
  predicate: (context: Context) => boolean,
  options: { continuous?: boolean } = {},
): TutorialAction<Context> {
  if (!Number.isFinite(duration) || duration <= 0) throw Error('Hold duration must be positive');
  return {
    label,
    create(context) {
      let elapsed = 0;
      return (seconds) => {
        if (predicate(context)) elapsed += seconds;
        else if (options.continuous) elapsed = 0;
        return Math.min(1, elapsed / duration);
      };
    },
  };
}

export function until<Context>(
  label: string,
  check: (context: Context) => TutorialResult,
): TutorialAction<Context> {
  return { label, create: (context) => () => check(context) };
}

/** Compose real actions in order. Completed stages stay latched; retry creates fresh state. */
export function sequence<Context>(
  label: string,
  actions: readonly TutorialAction<Context>[],
): TutorialAction<Context> {
  if (!actions.length) throw Error('A tutorial sequence needs at least one action');
  return {
    label,
    stages: actions.map((action) => action.label),
    create(context) {
      let index = 0;
      let evaluate = actions[0].create(context);
      return (seconds) => {
        if (index === actions.length) return 1;
        const result = evaluate(seconds);
        if (typeof result === 'number' && !Number.isFinite(result))
          throw Error('Tutorial action returned non-finite progress');
        const progress =
          typeof result === 'boolean' ? Number(result) : Math.max(0, Math.min(1, result));
        if (progress >= 1) {
          index++;
          if (index < actions.length) evaluate = actions[index].create(context);
          return index / actions.length;
        }
        return (index + progress) / actions.length;
      };
    },
  };
}
