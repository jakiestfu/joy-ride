import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import type { PickupEffectInput } from '../packages/engine/src/vehicle/pickup-effect';
import { TriggerClasses } from '../packages/engine/src/authoring/interactions/trigger-classes.ts';
import {
  PlaygroundZones,
  type ZoneVehicle,
} from '../packages/engine/src/authoring/interactions/zones.ts';
import type {
  PlaygroundRegistry,
  PlaygroundObject,
} from '../packages/engine/src/authoring/bindings/registry.ts';
import type { ObjectSpec, RouteSpec } from '../packages/engine/src/authoring/config/schema.ts';
test('playground zones regressions', async () => {
  class Style {
    values = new Map<
      string,
      {
        value: string;
        priority: string;
      }
    >();
    get visibility() {
      return this.getPropertyValue('visibility');
    }
    getPropertyValue(name: string) {
      return this.values.get(name)?.value ?? '';
    }
    getPropertyPriority(name: string) {
      return this.values.get(name)?.priority ?? '';
    }
    setProperty(name: string, value: string, priority = '') {
      this.values.set(name, { value, priority });
    }
    removeProperty(name: string) {
      this.values.delete(name);
    }
  }
  class ClassList {
    values = new Set<string>();
    reads = 0;
    writes = 0;
    contains(token: string) {
      this.reads++;
      return this.values.has(token);
    }
    toggle(token: string, enabled: boolean) {
      this.writes++;
      if (enabled) this.values.add(token);
      else this.values.delete(token);
    }
  }
  class Target extends EventTarget {
    classList = new ClassList();
    reads = 0;
    writes = 0;
    style = new Style();
    attrs = new Map<string, string>();
    children: Target[] = [];
    parentElement: Target | null = null;
    clicks = 0;
    disabled = false;
    hidden = false;
    box = { center: { x: 0, y: 0 }, halfX: { x: 5, y: 0 }, halfY: { x: 0, y: 5 } };
    getAttribute(name: string) {
      this.reads++;
      return this.attrs.get(name) ?? null;
    }
    setAttribute(name: string, value: string) {
      this.writes++;
      this.attrs.set(name, value);
    }
    removeAttribute(name: string) {
      this.attrs.delete(name);
    }
    contains(target: Target): boolean {
      return this === target || this.children.some((child) => child.contains(target));
    }
    matches(selector: string): boolean {
      if (selector === 'input[type="checkbox"],[role="checkbox"],[role="switch"]')
        return (
          this instanceof Input || ['checkbox', 'switch'].includes(this.attrs.get('role') ?? '')
        );
      if (selector === ':disabled,[aria-disabled="true"]') return this.disabled;
      if (selector === '[data-jr-route]') return this.attrs.has('data-jr-route');
      if (selector === '[data-jr-objective]') return this.attrs.has('data-jr-objective');
      if (selector.startsWith('#')) return this.attrs.get('id') === selector.slice(1);
      return false;
    }
    closest(selector: string): Target | null {
      return this.matches(selector) ? this : (this.parentElement?.closest(selector) ?? null);
    }
    querySelectorAll(selector: string): Target[] {
      return this.children.flatMap((child) => [
        ...(child.matches(selector) ? [child] : []),
        ...child.querySelectorAll(selector),
      ]);
    }
    querySelector(selector: string) {
      return this.querySelectorAll(selector)[0] ?? null;
    }
    click() {
      this.clicks++;
    }
  }
  class Input extends Target {
    private value = false;
    checkedReads = 0;
    checkedWrites = 0;
    get checked() {
      this.checkedReads++;
      return this.value;
    }
    set checked(value: boolean) {
      this.checkedWrites++;
      this.value = value;
    }
    indeterminate = false;
    override click() {
      this.checked = !this.checked;
      super.click();
    }
  }
  Object.entries({
    Element: Target,
    HTMLElement: Target,
    HTMLInputElement: Input,
    Node: Target,
  }).forEach(([key, value]) => vi.stubGlobal(key, value));
  class Canvas extends Target {}
  Object.entries({ HTMLCanvasElement: Canvas }).forEach(([key, value]) =>
    vi.stubGlobal(key, value),
  );
  function scene(
    entries: [string, ObjectSpec, Target?][],
    definitions: {
      routes?: Record<string, RouteSpec>;
    } = {},
  ) {
    const root = new Target();
    const objects = entries.map(([id, spec, target = new Target()]) => ({
      id,
      spec,
      target,
      revision: 1,
    })) as unknown as PlaygroundObject[];
    root.children = objects.map((object) => object.target as unknown as Target);
    for (const child of root.children) child.parentElement = root;
    const listeners = new Set<() => void>();
    const errors: unknown[] = [];
    const registry = {
      root,
      definitions,
      get objects() {
        return objects;
      },
      subscribe(listener: () => void) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      get(target: Element) {
        return objects.find((object) => object.target === target);
      },
      report(error: unknown) {
        errors.push(error);
      },
    } as unknown as PlaygroundRegistry;
    let measurements = 0;
    const pickups: { id: string; input: PickupEffectInput }[] = [];
    const rewards: { point: { x: number; y: number }; amount: number }[] = [];
    const zones = new PlaygroundZones(
      registry,
      (target) => {
        measurements++;
        const element = target as unknown as Target;
        return element.hidden || element.style.visibility === 'hidden' ? null : element.box;
      },
      undefined,
      undefined,
      (id, input) => pickups.push({ id, input }),
      (point, amount) => rewards.push({ point, amount }),
    );
    const events: {
      name: string;
      detail: Record<string, unknown>;
    }[] = [];
    zones.onEvent((name, detail) => events.push({ name, detail }));
    const vehicle = (x: number, speedMps = 0, id = 'player'): ZoneVehicle => ({
      id,
      player: id === 'player',
      position: { x, y: 0 },
      speedMps,
      angle: 0,
      lengthPx: 4,
      widthPx: 2,
    });
    const step = (x: number, seconds = 0.1, speed = 0, active = true) =>
      zones.step([vehicle(x, speed)], seconds, active);
    return {
      root,
      objects,
      zones,
      events,
      pickups,
      rewards,
      errors,
      get measurements() {
        return measurements;
      },
      vehicle,
      step,
      invalidate: () => listeners.forEach((listener) => listener()),
    };
  }
  {
    const target = new Target();
    const s = scene([['frame-zone', { trigger: true }, target]]);
    s.step(0);
    s.step(0);
    assert.equal(
      s.measurements,
      2,
      'direct fixed-step tests retain fresh geometry without a frame boundary',
    );
    s.zones.beginFrame();
    s.step(0);
    s.step(0);
    assert.equal(s.measurements, 3, 'fixed catch-up steps share one presentation measurement');
    s.zones.step(
      Array.from({ length: 8 }, (_, index) => s.vehicle(0, 0, index ? `other-${index}` : 'player')),
      1 / 120,
    );
    assert.equal(s.measurements, 3, 'additional vehicles reuse the same zone geometry');
    target.box = { ...target.box, center: { x: 100, y: 0 } };
    s.step(0);
    assert.equal(s.measurements, 3, 'one frame retains a consistent geometry snapshot');
    s.zones.beginFrame();
    s.step(0);
    assert.equal(s.measurements, 4, 'the next frame observes a moved target');
    target.hidden = true;
    s.zones.beginFrame();
    s.step(0);
    s.step(0);
    assert.equal(s.measurements, 5, 'a null geometry result is also cached for one frame');
    target.hidden = false;
    s.zones.beginFrame();
    s.step(100);
    assert.equal(s.measurements, 6, 'the next frame remeasures a newly visible target');
    s.zones.dispose();
  }
  {
    const canvas = new Canvas();
    const s = scene([['canvas-zone', { trigger: true }, canvas]]);
    s.step(0);
    const entered = s.events.find((event) => event.name === 'trigger:enter')!.detail;
    assert.equal(
      (entered.object as PlaygroundObject).target,
      canvas,
      'canvas triggers retain their original host target rather than a checkpoint raster copy',
    );
    s.zones.dispose();
  }
  {
    const button = new Target();
    const s = scene([['button', { trigger: 'click' }, button]]);
    s.step(0);
    s.step(0);
    const enter = s.events.find((event) => event.name === 'trigger:enter')!.detail;
    const qualify = s.events.find((event) => event.name === 'trigger:qualify')!.detail;
    assert.equal(
      (
        enter.state as {
          stopped: boolean;
        }
      ).stopped,
      false,
      'earlier event snapshots retain their pre-qualification state',
    );
    assert.equal(
      (
        qualify.state as {
          stopped: boolean;
        }
      ).stopped,
      true,
    );
    assert(Object.isFrozen(enter.state), 'public event payload state is immutable');
    assert.equal(enter.object, s.objects[0], 'public events retain registered object identity');
    assert.equal(button.clicks, 1);
    s.step(12);
    s.step(0);
    assert.equal(button.clicks, 1, 'small boundary movement does not rearm');
    s.step(50);
    s.step(0);
    assert.equal(button.clicks, 2, 'leaving past margin rearms a visit');
    const count = s.events.length;
    const save = s.zones.captureState();
    s.zones.reset();
    s.zones.restoreState(save);
    assert.equal(s.events.length, count, 'restoring never replays external actions or events');
    s.step(0);
    assert.equal(button.clicks, 2, 'restored qualified visit stays qualified');
    assert.equal(s.errors.length, 0);
    s.zones.dispose();
  }
  {
    const s = scene([['parking', { trigger: { preset: 'parking', dwellSeconds: 0.5 } }]]);
    s.step(0, 1, -10);
    assert.equal(
      s.events.filter((e) => e.name === 'trigger:stop').length,
      0,
      'reverse motion is not stopped',
    );
    s.step(0, 0.3);
    s.step(0, 10, 0, false);
    s.step(0, 0.3);
    assert.equal(
      s.events.filter((e) => e.name === 'trigger:stop').length,
      0,
      'paused time never contributes dwell',
    );
    s.step(0, 0.2);
    assert.equal(s.events.filter((e) => e.name === 'trigger:stop').length, 1);
    const stop = s.events.find((e) => e.name === 'trigger:stop')!;
    assert.equal(
      (
        stop.detail.state as {
          stopped: boolean;
        }
      ).stopped,
      true,
    );
    assert(s.events.some((e) => e.name === 'trigger:change'));
    s.zones.dispose();
  }
  {
    for (const trigger of [
      { preset: 'parking' as const, dwellSeconds: 0.3 },
      { when: 'stop' as const, dwellSeconds: 0.3, maxSpeedMps: 0.5 },
    ]) {
      const s = scene([['stop-reward', { trigger, points: 40 }]]);
      s.step(0, 0.5, 2);
      s.step(0, 0.2, 0);
      assert.equal(
        s.rewards.length,
        0,
        'entering a stop zone or partially dwelling cannot award points',
      );
      s.step(0, 0.1, 3);
      s.step(0, 0.2, 0);
      assert.equal(s.rewards.length, 0, 'moving interrupts reward dwell');
      s.step(0, 0.11, 0);
      assert.deepEqual(
        s.rewards,
        [{ point: { x: 0, y: 0 }, amount: 40 }],
        'a qualified parking or custom stop awards floating points',
      );
      s.step(0, 2, 0);
      assert.equal(s.rewards.length, 1, 'remaining parked cannot repeatedly award points');
      const saved = s.zones.captureState();
      s.zones.restoreState(saved);
      s.step(0, 0.5, 0);
      assert.equal(s.rewards.length, 1, 'restoring a successful stop does not replay its reward');
      s.step(30);
      s.step(0, 0.31, 0);
      assert.equal(s.rewards.length, 2, 'repeat-per-visit stop rewards rearm after departure');
      s.zones.reset();
      s.step(0, 0.5, 0);
      assert.equal(
        s.rewards.length,
        2,
        'reset beneath a parked vehicle requires departure before another reward',
      );
      s.step(30);
      s.step(0, 0.31, 0);
      assert.equal(s.rewards.length, 3, 'scene reset rearms stop rewards after departure');
      s.zones.dispose();
    }
    const s = scene([
      [
        'shared-parking',
        {
          trigger: { preset: 'parking', repeat: 'scene', vehicles: 'all', dwellSeconds: 0.3 },
          points: 50,
        },
      ],
    ]);
    s.zones.step([s.vehicle(0), s.vehicle(0, 0, 'other')], 0.31);
    assert.equal(s.rewards.length, 1, 'once-per-scene parking rewards are shared across vehicles');
    s.step(30);
    s.step(0, 0.31);
    assert.equal(s.rewards.length, 1, 'once-per-scene parking cannot reward another visit');
    s.zones.dispose();
    for (const points of [undefined, 0]) {
      const plain = scene([['unscored-parking', { trigger: 'parking', points }]]);
      plain.step(0, 1);
      assert.equal(plain.rewards.length, 0, 'parking points remain optional');
      plain.zones.dispose();
    }
  }
  {
    const pickup = new Target();
    const s = scene([['pickup', { trigger: { preset: 'pickup', vehicles: 'all' } }, pickup]]);
    s.zones.step([s.vehicle(0), s.vehicle(0, 0, 'other')], 0.1);
    assert.equal(
      s.events.filter((e) => e.name === 'trigger:qualify').length,
      1,
      'scene pickup is consumed once across vehicles',
    );
    const save = s.zones.captureState();
    assert(save.visits.has(pickup as unknown as Element), 'checkpoint retains actual DOM keys');
    s.zones.reset();
    assert.equal(pickup.style.visibility, '');
    const count = s.events.length;
    s.zones.restoreState(save);
    assert.equal(pickup.style.visibility, 'hidden');
    assert.equal(s.events.length, count);
    s.zones.dispose();
    assert.equal(pickup.style.visibility, '');
  }
  {
    for (const color of [undefined, '#5f2a89']) {
      const target = new Target();
      const s = scene([
        [
          'reward',
          {
            trigger: { preset: 'pickup', vehicles: 'all' },
            points: 25,
            ...(color ? { pickupEffectColor: color } : {}),
          },
          target,
        ],
      ]);
      s.zones.step([s.vehicle(0), s.vehicle(0, 0, 'other')], 0.1);
      assert.deepEqual(
        s.rewards,
        [{ point: { x: 0, y: 0 }, amount: 25 }],
        'a scene pickup rewards once across vehicles, with or without an optical effect',
      );
      assert.equal(s.pickups.length, color ? 1 : 0);
      const saved = s.zones.captureState();
      s.zones.restoreState(saved);
      s.step(0);
      s.step(30);
      s.step(0);
      assert.equal(
        s.rewards.length,
        1,
        'checkpoint restoration and reentry cannot replay a consumed reward',
      );
      s.zones.reset();
      s.step(30);
      s.step(0);
      assert.equal(s.rewards.length, 2, 'reset re-arms pickup rewards after leaving');
      s.zones.dispose();
    }
    for (const points of [undefined, 0]) {
      const s = scene([
        ['visual-only', { trigger: 'pickup', points, pickupEffectColor: '#a7923e' }],
      ]);
      s.step(0);
      assert.equal(s.rewards.length, 0, 'omitted and zero points do not create score feedback');
      assert.equal(s.pickups.length, 1, 'the color effect does not require points');
      s.zones.dispose();
    }
    const s = scene([['plain-trigger', { trigger: true, points: 25 }]]);
    s.step(0);
    assert.equal(s.rewards.length, 0, 'ordinary triggers do not award pickup points');
    s.zones.dispose();
  }
  {
    for (const [start, end, expected] of [
      [{ x: -30, y: 0 }, { x: 30, y: 0 }, Math.PI],
      [{ x: 30, y: 0 }, { x: -30, y: 0 }, 0],
      [{ x: 0, y: -30 }, { x: 0, y: 30 }, Math.PI / 2],
      [{ x: -30, y: -30 }, { x: 30, y: 30 }, (Math.PI * 3) / 4],
    ] as const) {
      const pickup = new Target();
      const s = scene([['colored', { trigger: 'pickup', pickupEffectColor: '#349dff' }, pickup]]);
      const car = { ...s.vehicle(0, 28), position: start };
      s.zones.step([car], 1 / 120);
      s.zones.step([{ ...car, position: end }], 1 / 120);
      assert.equal(s.pickups.length, 1, 'fast crossings deliver one optical pulse');
      assert.equal(s.pickups[0].id, 'player');
      assert.equal(s.pickups[0].input.color, '#349dff');
      assert.ok(Math.abs(s.pickups[0].input.velocity - 28) < 1e-8);
      assert.ok(
        Math.abs(
          Math.atan2(
            Math.sin(s.pickups[0].input.angle - expected),
            Math.cos(s.pickups[0].input.angle - expected),
          ),
        ) < 1e-6,
        'entry direction is measured at first contact, before passing the pickup',
      );
      s.zones.step([{ ...car, position: start }], 1 / 120);
      assert.equal(s.pickups.length, 1, 'consumed pickups cannot replay the shimmer');
      s.zones.dispose();
    }
    for (const [velocityMps, heading, expected] of [
      [{ x: 3, y: -4 }, 0, Math.atan2(-4, -3)],
      [{ x: 10, y: 0 }, -Math.PI / 2, Math.PI / 2],
      [{ x: 0, y: -12 }, 0, -Math.PI / 2],
    ] as const) {
      const pickup = new Target();
      pickup.box.center = { x: 1, y: 1 }; // Off-centre contact must not steer the effect toward the pickup centre.
      const s = scene([['drift', { trigger: 'pickup', pickupEffectColor: '#ff6b19' }, pickup]]);
      s.zones.step([{ ...s.vehicle(0, 99), angle: heading, velocityMps }], 1 / 120);
      assert.equal(s.pickups.length, 1);
      assert.ok(
        Math.abs(
          Math.atan2(
            Math.sin(s.pickups[0].input.angle - expected),
            Math.cos(s.pickups[0].input.angle - expected),
          ),
        ) < 1e-6,
        'intercept angle follows motion relative to the vehicle heading, including drift',
      );
      assert.equal(
        s.pickups[0].input.velocity,
        Math.hypot(velocityMps.x, velocityMps.y),
        'intercept speed comes from the same velocity vector',
      );
      s.zones.dispose();
    }
    {
      const moving = new Target();
      moving.box = { center: { x: 20, y: 0 }, halfX: { x: 0.2, y: 0 }, halfY: { x: 0, y: 0.2 } };
      const s = scene([['moving', { trigger: 'pickup', pickupEffectColor: '#ff6b19' }, moving]]);
      const car = { ...s.vehicle(0), velocityMps: { x: 0, y: 0 } };
      s.zones.step([car], 1);
      moving.box.center = { x: -20, y: 0 };
      s.zones.step([car], 1);
      assert.equal(
        s.pickups.length,
        1,
        'moving targets cross the stored pose of a stationary vehicle',
      );
      assert.equal(s.pickups[0].input.velocity, 40);
      assert.ok(Math.abs(s.pickups[0].input.origin!.x - 0.5) < 1e-6);
      assert.ok(Math.abs(Math.abs(s.pickups[0].input.angle) - Math.PI) < 1e-6);
      s.zones.dispose();
    }
    {
      const rotating = new Target();
      rotating.box = {
        center: { x: 1.85, y: 0 },
        halfX: { x: 0.05, y: 0 },
        halfY: { x: 0, y: 0.05 },
      };
      const s = scene([
        ['rotation', { trigger: 'pickup', pickupEffectColor: '#ff6b19' }, rotating],
      ]);
      const car = {
        ...s.vehicle(0),
        widthPx: 1,
        velocityMps: { x: 0, y: 0 },
        angularVelocity: Math.PI,
      };
      s.zones.step([{ ...car, angle: -Math.PI / 4 }], 0.5);
      s.zones.step([{ ...car, angle: Math.PI / 4 }], 0.5);
      assert.equal(
        s.pickups.length,
        1,
        'rotating silhouettes collect targets between endpoint poses',
      );
      assert.ok(
        s.pickups[0].input.velocity > 5,
        'contact velocity includes rotation around the stationary centre',
      );
      assert.ok(Math.abs(s.pickups[0].input.origin!.x) <= 0.5);
      assert.ok(Math.abs(s.pickups[0].input.origin!.y) <= 0.5);
      s.zones.dispose();
    }
    {
      const target = new Target();
      const s = scene([
        [
          'center-pickup',
          { trigger: { preset: 'pickup', containment: 'center' }, pickupEffectColor: '#239a7f' },
          target,
        ],
      ]);
      s.step(6);
      assert.equal(
        s.pickups.length,
        0,
        'a silhouette contact respects an explicitly authored center collection rule',
      );
      assert.equal(target.style.visibility, '');
      s.step(4);
      assert.equal(
        s.pickups.length,
        1,
        'the pickup qualifies once the chosen containment rule is met',
      );
      s.zones.dispose();
    }
    const plain = scene([['plain', { trigger: 'pickup' }]]);
    plain.step(0);
    assert.equal(plain.pickups.length, 0, 'uncolored pickups retain their existing behavior');
    plain.zones.dispose();
  }
  {
    const a = new Target(),
      b = new Target();
    b.box.center.x = 50;
    const s = scene([
      ['a', { trigger: true }, a],
      ['b', { trigger: 'pickup' }, b],
    ]);
    const route = s.zones.route('delivery', { order: 'ordered', stops: ['a', 'b'] });
    s.step(50);
    assert.equal(b.style.visibility, '', 'out-of-order pickup remains available');
    s.step(100);
    s.step(0);
    assert.equal(route.state[0].completed, 1);
    s.step(50);
    assert.equal(route.state[0].complete, true);
    assert.equal(s.events.filter((e) => e.name === 'route:complete').length, 1);
    route.reset();
    assert.equal(b.style.visibility, '');
    assert.equal(route.state.length, 0);
    s.zones.dispose();
  }
  {
    const a = new Target(),
      b = new Target();
    b.box.center.x = 50;
    const s = scene([
      ['start', { trigger: true }, a],
      ['finish', { trigger: 'parking', points: 60 }, b],
    ]);
    s.zones.route('parking-objective', { order: 'ordered', stops: ['start', 'finish'] });
    s.step(50, 1);
    assert.equal(s.rewards.length, 0, 'an out-of-order parking stop cannot award points');
    s.step(0);
    s.step(50, 1);
    assert.equal(s.rewards[0].amount, 60, 'the parking stop awards after the preceding checkpoint');
    s.zones.dispose();
  }
  {
    const a = new Target(),
      b = new Target();
    b.box.center.x = 50;
    const s = scene([
      ['a', { trigger: true }, a],
      ['b', { trigger: true }, b],
    ]);
    const route = s.zones.route('any', { order: 'any', stops: ['a', 'b'] });
    s.step(50);
    s.step(0);
    assert.equal(route.state[0].complete, true);
    s.zones.dispose();
  }
  {
    const s = scene([['a', { trigger: true, points: 35 }]]);
    const route = s.zones.route('deliberate', {
      stops: [{ target: 'a', when: 'stop', dwellSeconds: 0.5, maxSpeedMps: 0.1 }],
    });
    s.step(0, 0.1);
    assert.equal(route.state.length, 0, 'route descriptor overrides drive-through default');
    assert.equal(s.rewards.length, 0, 'a route stop override also waits before awarding points');
    s.step(0, 0.4);
    assert.equal(route.state[0].complete, true);
    assert(s.events.some((e) => e.name === 'trigger:stop'));
    assert.equal(s.rewards[0].amount, 35, 'a qualified route-authored stop awards its zone points');
    s.zones.dispose();
  }
  {
    const first = new Target(),
      last = new Target();
    last.box.center.x = 50;
    const s = scene([
      ['first', { trigger: true }, first],
      ['last', { trigger: 'parking' }, last],
    ]);
    s.root.setAttribute('data-jr-objective', 'delivery');
    s.root.setAttribute('data-jr-objective-order', 'ordered');
    s.step(50, 1);
    assert.equal(
      s.events.filter((e) => e.name === 'objective:progress').length,
      0,
      'canonical HTML objectives gate out-of-order steps',
    );
    s.step(0);
    s.step(50, 1);
    const completion = s.events.find((e) => e.name === 'objective:complete')!;
    assert.deepEqual(completion.detail.objective, {
      id: 'delivery',
      type: 'steps',
      current: 2,
      target: 2,
      complete: true,
    });
    assert.equal(s.events.filter((e) => e.name === 'objective:complete').length, 1);
    s.zones.dispose();
  }
  {
    const s = scene([['gate', { trigger: true }]]);
    s.step(-50);
    s.step(50, 0.1, 100);
    assert.deepEqual(
      s.events
        .filter((e) => ['trigger:enter', 'trigger:qualify', 'trigger:leave'].includes(e.name))
        .map((e) => e.name),
      ['trigger:enter', 'trigger:qualify', 'trigger:leave'],
    );
    s.step(50);
    assert.equal(s.events.filter((e) => e.name === 'trigger:qualify').length, 1);
    s.zones.dispose();
  }
  {
    const button = new Target();
    button.disabled = true;
    const s = scene([['button', { trigger: 'click' }, button]]);
    s.step(0);
    assert.equal(button.clicks, 0);
    assert.equal(s.events.filter((e) => e.name === 'trigger:qualify').length, 0);
    button.disabled = false;
    s.step(50);
    s.step(0);
    assert.equal(button.clicks, 1);
    s.zones.dispose();
  }
  {
    const target = new Target();
    target.hidden = true;
    const s = scene([['hidden', { trigger: 'click' }, target]]);
    s.step(0);
    assert.equal(target.clicks, 0);
    target.hidden = false;
    s.step(0);
    assert.equal(target.clicks, 1);
    s.zones.dispose();
  }
  {
    const s = scene([['gate', { trigger: true }]]);
    s.step(-50);
    s.zones.relocateVehicle('player');
    s.step(50);
    assert.equal(
      s.events.filter((e) => e.name === 'trigger:qualify').length,
      0,
      'placement never sweeps through intervening triggers',
    );
    s.step(0);
    assert.equal(
      s.events.filter((e) => e.name === 'trigger:qualify').length,
      1,
      'arrival after placement still qualifies',
    );
    s.zones.dispose();
  }
  {
    const target = new Target(),
      s = scene([['gate', { trigger: true }, target]]);
    s.zones.dispose();
    let scrollX = 0;
    const zones = new PlaygroundZones(
      s.zones.registry,
      () => target.box,
      (point) => ({ x: point.x + scrollX, y: point.y }),
      (point) => ({ x: point.x - scrollX, y: point.y }),
    );
    let qualified = 0;
    zones.onEvent((name) => {
      if (name === 'trigger:qualify') qualified++;
    });
    zones.step([s.vehicle(-50)], 0.1);
    scrollX = 100;
    target.box.center.x = -100;
    zones.step([s.vehicle(-150)], 0.1);
    assert.equal(qualified, 0, 'scrolling cannot sweep a stationary car through a target');
    zones.step([s.vehicle(-100)], 0.1);
    assert.equal(qualified, 1, 'real travel after scrolling still qualifies');
    zones.dispose();
  }
  const phases = {
    enteredClass: 'in-zone active',
    dwellingClass: 'waiting active',
    successClass: 'done',
  };
  {
    const control = new Input();
    control.checked = true;
    control.indeterminate = true;
    const s = scene([['switch', { trigger: 'toggle' }, control]]);
    s.step(50); // Discovery captures the authored value before either input path.
    const reads = control.checkedReads,
      writes = control.checkedWrites;
    for (let frame = 0; frame < 120; frame++) s.step(50);
    assert.equal(
      control.checkedReads,
      reads,
      'cached control baselines cause no steady-frame reads',
    );
    assert.equal(
      control.checkedWrites,
      writes,
      'cached control baselines cause no steady-frame writes',
    );
    control.click();
    s.zones.reset();
    assert(control.checked, 'reset restores a manually changed authored checkbox');
    assert(control.indeterminate);
    s.step(0);
    assert(!control.checked, 'driving toggles the real control');
    const saved = s.zones.captureState();
    const clicks = control.clicks;
    s.zones.reset();
    assert(control.checked, 'scene reset restores the original checked value');
    assert.equal(control.clicks, clicks, 'reset never replays native activation');
    s.zones.restoreState(saved);
    assert(!control.checked, 'checkpoint restores the saved live control value');
    s.zones.reset();
    s.zones.reset();
    assert(control.checked, 'repeated resets retain the original baseline');
    s.zones.dispose();
  }
  {
    const control = new Target();
    control.attrs.set('role', 'switch');
    control.attrs.set('aria-checked', 'mixed');
    const s = scene([['switch', { trigger: 'toggle' }, control]]);
    s.step(50);
    control.attrs.set('aria-checked', 'true');
    s.zones.reset();
    assert.equal(
      control.attrs.get('aria-checked'),
      'mixed',
      'ARIA controls restore their authored state',
    );
    s.zones.dispose();
  }
  const phaseOf = (target: Target) => target.getAttribute('data-jr-trigger-state');
  {
    const pickup = new Target();
    const s = scene([['pickup', { trigger: { preset: 'pickup', ...phases } }, pickup]]);
    s.step(0);
    assert.equal(pickup.style.visibility, 'hidden');
    s.zones.reset();
    for (let frame = 0; frame < 120; frame++) s.step(0);
    assert.equal(pickup.style.visibility, '', 'reset pickup stays restored beneath a parked car');
    assert.equal(phaseOf(pickup), 'idle', 'reset clears success without immediately reapplying it');
    s.zones.reset();
    s.step(0);
    assert.equal(pickup.style.visibility, '', 'repeated resets retain the exit guard');
    const saved = s.zones.captureState();
    s.step(50);
    s.zones.restoreState(saved);
    s.step(0);
    assert.equal(pickup.style.visibility, '', 'checkpoints preserve reset rearming');
    s.step(50);
    s.step(0);
    assert.equal(
      pickup.style.visibility,
      'hidden',
      'leaving and returning rearms the restored pickup',
    );
    s.zones.dispose();
  }
  {
    const target = new Target();
    target.classList.values.add('host');
    const s = scene([
      ['parking', { trigger: { preset: 'parking', dwellSeconds: 0.5, ...phases } }, target],
    ]);
    s.step(0, 0.1, 2);
    assert.equal(phaseOf(target), 'entered');
    assert.deepEqual([...target.classList.values].sort(), ['active', 'host', 'in-zone']);
    s.step(0, 0.1);
    assert.equal(phaseOf(target), 'dwelling');
    assert(target.classList.values.has('waiting'));
    const reads = target.reads,
      classReads = target.classList.reads,
      writes = target.writes,
      classWrites = target.classList.writes;
    s.step(0, 0.1);
    assert.equal(target.reads, reads, 'unchanged phase has no attribute reads');
    assert.equal(target.writes, writes, 'unchanged phase has no attribute writes');
    assert.equal(target.classList.reads, classReads, 'unchanged phase has no class reads');
    assert.equal(target.classList.writes, classWrites, 'unchanged phase has no class writes');
    s.step(0, 0.1, 2);
    assert.equal(phaseOf(target), 'entered', 'movement interrupts dwelling');
    s.step(0, 0.3);
    assert.equal(phaseOf(target), 'dwelling', 'dwell restarts from zero');
    const checkpoint = s.zones.captureState();
    s.step(0, 0.2);
    assert.equal(phaseOf(target), 'success');
    assert.deepEqual([...target.classList.values].sort(), ['done', 'host']);
    const actions = s.events.filter((e) => e.name === 'trigger:qualify').length;
    s.zones.restoreState(checkpoint);
    assert.equal(phaseOf(target), 'dwelling');
    assert(target.classList.values.has('waiting'));
    assert.equal(
      s.events.filter((e) => e.name === 'trigger:qualify').length,
      actions,
      'restoring presentation never replays actions',
    );
    s.step(0, 0.1, 0, false);
    assert.equal(phaseOf(target), 'entered', 'pause cancels dwell');
    assert.equal(
      (
        s.events.at(-1)!.detail.state as {
          phase: string;
        }
      ).phase,
      'entered',
    );
    s.step(0, 0.5);
    s.step(50);
    assert.equal(phaseOf(target), 'success', 'success remains visible after leaving');
    s.step(0, 0.1, 2);
    assert.equal(phaseOf(target), 'entered', 'a new visit rearms the presentation');
    s.objects[0] = { ...s.objects[0], spec: { enabled: false, trigger: true } };
    s.invalidate();
    s.step(0);
    assert.deepEqual([...target.classList.values], ['host'], 'disabling restores host classes');
    s.zones.dispose();
  }
  {
    const target = new Target();
    const s = scene([['through', { trigger: { ...phases } }, target]]);
    s.step(0);
    assert.equal(phaseOf(target), 'success');
    assert.deepEqual(
      s.events
        .filter((e) => e.name === 'trigger:enter' || e.name === 'trigger:qualify')
        .map(
          (e) =>
            (
              e.detail.state as {
                phase: string;
              }
            ).phase,
        ),
      ['entered', 'success'],
    );
    assert(
      !s.events.some(
        (e) =>
          (
            e.detail.state as {
              phase?: string;
            }
          )?.phase === 'dwelling',
      ),
    );
    s.zones.reset();
    assert.equal(phaseOf(target), null);
    assert.equal(target.classList.values.size, 0);
    s.zones.dispose();
  }
  {
    const first = new Target(),
      second = new Target();
    first.box.center.x = -50;
    const s = scene([
      ['a', { trigger: { preset: 'parking', ...phases } }, first],
      ['b', { trigger: { preset: 'parking', ...phases } }, second],
    ]);
    const route = s.zones.route('route', { order: 'ordered', stops: ['a', 'b'] });
    s.step(0, 1);
    assert.equal(phaseOf(second), 'entered', 'blocked route stops never dwell or succeed');
    s.step(-50, 1);
    s.step(0, 1);
    assert.equal(phaseOf(first), 'success', 'completed stops stay successful after departure');
    assert.equal(phaseOf(second), 'success');
    route.reset();
    assert.equal(first.classList.values.size, 0);
    assert.equal(second.classList.values.size, 0);
    s.zones.dispose();
  }
  {
    const target = new Target();
    target.disabled = true;
    const s = scene([['button', { trigger: { preset: 'click', ...phases } }, target]]);
    s.step(0);
    assert.equal(phaseOf(target), 'entered', 'rejected native actions are not successful');
    s.zones.dispose();
  }
  {
    const target = new Target();
    const s = scene([
      ['other', { trigger: { preset: 'parking', vehicles: 'all', ...phases } }, target],
    ]);
    s.zones.step([s.vehicle(0, 0, 'bot'), s.vehicle(50)], 0.1);
    assert.equal(
      phaseOf(target),
      'dwelling',
      'an absent player does not overwrite non-player presentation',
    );
    assert(
      s.events.some(
        (e) =>
          e.name === 'trigger:change' &&
          (
            e.detail.vehicle as {
              id: string;
            }
          ).id === 'bot',
      ),
    );
    s.zones.step([s.vehicle(0, 0, 'bot'), s.vehicle(0, 2)], 0.5);
    assert.equal(phaseOf(target), 'success', 'success wins across vehicles');
    s.zones.dispose();
  }
  {
    const classes = new TriggerClasses(),
      target = new Target(),
      html = target as unknown as HTMLElement;
    target.classList.values.add('host');
    target.classList.values.add('done');
    classes.apply(html, phases, 'entered');
    target.classList.values.add('host-added');
    classes.apply(html, { enteredClass: 'replacement' }, 'entered');
    assert(target.classList.values.has('replacement'));
    assert(
      target.classList.values.has('done'),
      'reconfiguration restores original configured tokens',
    );
    assert(!target.classList.values.has('in-zone'));
    classes.reset();
    assert.deepEqual([...target.classList.values].sort(), ['done', 'host', 'host-added']);
    classes.apply(html, { enteredClass: 'temporary' }, 'entered');
    target.classList.values.delete('temporary');
    classes.reset();
    assert(!target.classList.values.has('temporary'), 'cleanup respects later host edits');
  }
  console.log(
    'Playground zones passed: entry/rearm, reverse speed, dwell/pause, consumption, routes, per-stop overrides, swept crossings and DOM-safe checkpoints.',
  );
  {
    const first = new Target(),
      second = new Target();
    second.box = { ...second.box, center: { x: 40, y: 0 } };
    const s = scene([
      ['one', { trigger: 'pickup' }, first],
      ['two', { trigger: 'pickup' }, second],
    ]);
    s.step(0);
    s.step(40);
    assert.equal(first.style.visibility, 'hidden');
    assert.equal(second.style.visibility, 'hidden');
    s.zones.resetObject(first as unknown as Element);
    assert.equal(first.style.visibility, '', 'one pickup returns');
    assert.equal(second.style.visibility, 'hidden', 'other pickup remains consumed');
    s.step(0);
    assert.equal(first.style.visibility, 'hidden', 'a reset pickup can be collected again');
    s.zones.dispose();
  }
});
