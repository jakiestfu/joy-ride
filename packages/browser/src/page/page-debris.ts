import {
  Debris,
  validateDebrisOptions,
  type DebrisOptions,
  type DebrisHandle,
  type DebrisVector,
  type DebrisBounds,
} from '@joy-ride/engine/debris';
import type { PlaygroundObject } from '@joy-ride/engine/playground';

export type PageDebrisTarget = string | Element | Iterable<Element>;
export type PageDebrisHandle = DebrisHandle;
type Request = { target: PageDebrisTarget; options: DebrisOptions; id: string };
type Applied = { signature: string; handle: DebrisHandle; owner: string; amount: number };
/** Element anchors become stable scene coordinates once, not one DOM node or loop per particle. */
export class PageDebris {
  private applied = new Map<Element, Applied>();
  private requests = new Set<Request>();
  private objects: readonly PlaygroundObject[] = [];
  private serial = 0;
  private nextMeasure = 0;
  private disposed = false;
  private failures = new Map<Element, string>();
  constructor(
    private readonly simulation: Debris,
    private readonly project: (point: DebrisVector) => DebrisVector,
    private readonly root: Element | Document,
    private readonly report: (error: unknown, target?: Element) => void,
  ) {}
  add(target: PageDebrisTarget, options: DebrisOptions = {}): PageDebrisHandle {
    if (this.disposed) throw new Error('Playground debris is disposed');
    validateDebrisOptions(options);
    if (typeof target === 'string') this.root.querySelectorAll(target);
    const request: Request = {
      id: `page-debris-${++this.serial}`,
      target: typeof target === 'string' || target instanceof Element ? target : [...target],
      options: structuredClone(options),
    };
    if (
      typeof request.target !== 'string' &&
      !(request.target instanceof Element) &&
      [...request.target].some((element) => !(element instanceof Element))
    )
      throw new TypeError('Debris targets must be elements');
    this.requests.add(request);
    this.sync(this.objects, true);
    const active = () =>
      !this.disposed && [...this.requests].some((item) => item.id === request.id);
    return {
      id: request.id,
      reset: () => {
        if (active())
          for (const item of this.applied.values())
            if (item.owner === request.id) item.handle.reset();
      },
      gust: (velocity) => {
        if (active())
          for (const item of this.applied.values())
            if (item.owner === request.id) item.handle.gust(velocity);
      },
      dispose: () => {
        if (!active()) return;
        for (const existing of this.requests)
          if (existing.id === request.id) this.requests.delete(existing);
        this.sync(this.objects, true);
      },
    };
  }
  /** Registrations are refreshed at most five times a second; scroll never changes scene anchors. */
  sync(objects: readonly PlaygroundObject[], force = false) {
    if (this.disposed) return;
    const now = performance.now();
    if (this.objects !== objects) force = true;
    this.objects = objects;
    if (!force && now < this.nextMeasure) return;
    this.nextMeasure = now + 200;
    const desired = new Map<Element, { options: DebrisOptions; owner: string }>();
    for (const object of objects) {
      if (
        object.spec.enabled === false ||
        !object.target.isConnected ||
        object.spec.debris === false
      )
        continue;
      const debris = object.spec.debris;
      if (debris)
        desired.set(object.target, { options: debris === true ? {} : debris, owner: 'html' });
    }
    for (const request of this.requests) {
      const targets =
        typeof request.target === 'string'
          ? [
              ...(this.root instanceof Element && this.root.matches(request.target)
                ? [this.root]
                : []),
              ...this.root.querySelectorAll(request.target),
            ]
          : request.target instanceof Element
            ? [request.target]
            : request.target;
      for (const target of targets)
        if (target.isConnected)
          desired.set(target, { options: request.options, owner: request.id });
    }
    for (const [target, item] of this.applied)
      if (!desired.has(target)) {
        item.handle.dispose();
        this.applied.delete(target);
        this.failures.delete(target);
      }
    for (const target of this.failures.keys())
      if (!desired.has(target)) this.failures.delete(target);
    for (const [target, request] of desired) {
      let signature = '';
      try {
        const rect = target.getBoundingClientRect();
        const a = this.project({ x: rect.left, y: rect.top }),
          b = this.project({ x: rect.right, y: rect.bottom });
        const bounds: DebrisBounds = {
          x: a.x,
          y: a.y,
          width: Math.max(0, b.x - a.x),
          height: Math.max(0, b.y - a.y),
        };
        signature = JSON.stringify([
          request.owner,
          request.options,
          ...[bounds.x, bounds.y, bounds.width, bounds.height].map((n) => Math.round(n / 4)),
        ]);
        const previous = this.applied.get(target);
        if (previous?.signature === signature || this.failures.get(target) === signature) continue;
        if (Object.values(bounds).some((value) => !Number.isFinite(value)))
          throw new RangeError('Invalid debris source geometry');
        if (this.simulation.count - (previous?.amount ?? 0) + (request.options.amount ?? 30) > 3000)
          throw new RangeError('Scene debris budget is 3000 particles');
        previous?.handle.dispose();
        const handle = this.simulation.scatter(bounds, request.options);
        this.failures.delete(target);
        this.applied.set(target, {
          signature,
          handle,
          owner: request.owner,
          amount: request.options.amount ?? 30,
        });
      } catch (error) {
        if (this.failures.get(target) !== signature) this.report(error, target);
        this.failures.set(target, signature);
      }
    }
  }
  gust(target: Element, velocity: DebrisVector) {
    this.applied.get(target)?.handle.gust(velocity);
  }
  reset(target?: Element) {
    for (const [element, item] of this.applied)
      if (!target || element === target) item.handle.reset();
  }
  captureState() {
    return {
      applied: [...this.applied].map(
        ([target, item]) => [target, { ...item, handle: item.handle.id }] as const,
      ),
      requests: [...this.requests],
      serial: this.serial,
    };
  }
  restoreState(state: ReturnType<PageDebris['captureState']>) {
    this.applied.clear();
    for (const [target, item] of state.applied) {
      const handle = this.simulation.get(item.handle);
      if (handle) this.applied.set(target, { ...item, handle });
    }
    this.requests = new Set(state.requests);
    this.serial = Math.max(this.serial, state.serial);
    this.failures.clear();
    this.nextMeasure = 0;
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const item of this.applied.values()) item.handle.dispose();
    this.applied.clear();
    this.failures.clear();
    this.requests.clear();
    this.objects = [];
  }
}
