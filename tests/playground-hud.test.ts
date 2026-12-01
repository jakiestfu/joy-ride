import { test } from 'vitest';
import assert from 'node:assert/strict';
import { PlaygroundHud, formatHudValue } from '../packages/engine/src/authoring/bindings/hud.ts';
import type { PlaygroundRegistry } from '../packages/engine/src/authoring/bindings/registry.ts';
import type { ObjectSpec } from '../packages/engine/src/authoring/config/schema.ts';
test('playground hud regressions', async () => {
  class TextNode {
    constructor(public data: string) {}
  }
  class Target {
    childNodes: TextNode[];
    replacements = 0;
    readonly ownerDocument = { createTextNode: (text: string) => new TextNode(text) };
    constructor(text: string) {
      this.childNodes = [new TextNode(text)];
    }
    get firstChild() {
      return this.childNodes[0] ?? null;
    }
    replaceChildren(...nodes: TextNode[]) {
      this.replacements++;
      this.childNodes = nodes;
    }
    get text() {
      return this.childNodes.map((node) => node.data).join('');
    }
  }
  const speed = new Target('Speed');
  const fps = new Target('FPS');
  const entries: {
    target: Element;
    spec: ObjectSpec;
  }[] = [
    {
      target: speed as unknown as Element,
      spec: { hud: { field: 'speed', unit: 'kmh', precision: 1 } },
    },
    { target: fps as unknown as Element, spec: { hud: { field: 'fps' } } },
  ];
  const registry = {
    get objects() {
      return entries;
    },
  } as Pick<PlaygroundRegistry, 'objects'>;
  const hud = new PlaygroundHud(registry);
  const snapshot = { fps: 60, speedMps: 10, rpm: 1800, gear: 'N', health: 600, points: 25 };
  hud.update(snapshot);
  assert.equal(speed.text, '36.0');
  assert.equal(fps.text, '60');
  hud.update({ ...snapshot });
  assert.equal(speed.replacements, 1, 'unchanged readouts retain their text node');
  const node = speed.firstChild;
  hud.update({ ...snapshot, speedMps: 20 });
  assert.equal(speed.firstChild, node, 'changed values update the owned text node');
  assert.equal(speed.text, '72.0');
  entries.pop();
  hud.update(snapshot);
  assert.equal(fps.text, 'FPS', 'removing a metric restores its original content');
  speed.replaceChildren(new TextNode('Application content'));
  hud.dispose();
  assert.equal(
    speed.text,
    'Application content',
    'cleanup never overwrites content replaced by the host',
  );
  assert.equal(formatHudValue({ field: 'speed', unit: 'mps', precision: 2 }, snapshot), '10.00');
  assert.equal(formatHudValue({ field: 'speed', precision: 2 }, snapshot), '22.37');
  assert.equal(formatHudValue({ field: 'gear' }, snapshot), 'N');
  assert.equal(formatHudValue({ field: 'fps' }, { ...snapshot, fps: NaN }), '—');
  console.log(
    'Declarative HUD passed: registry discovery, units, changed values, original nodes and ownership-aware cleanup.',
  );
});
