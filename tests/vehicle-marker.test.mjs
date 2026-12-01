import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { vehicleMarkerLayout } from '../packages/engine/src/rendering/vehicle/vehicle-marker.ts';
import { topViewportInset } from '../packages/engine/src/rendering/scene/viewport-occlusion.ts';

test('off-screen pointer clears stacked sticky headers and ignores ordinary page content', () => {
  const element = (top, bottom, position, parentElement = null) => ({
    parentElement,
    position,
    getBoundingClientRect: () => ({ top, bottom }),
  });
  const header = element(0, 76, 'sticky');
  const nav = element(76, 121, 'sticky');
  const link = element(88, 104, 'static', nav);
  const content = element(121, 400, 'static');
  const root = {
    elementsFromPoint: (_x, y) => (y < 76 ? [header] : y < 121 ? [link, nav] : [content]),
  };
  vi.stubGlobal('getComputedStyle', (node) => ({
    position: node.position,
    visibility: 'visible',
    opacity: '1',
  }));
  try {
    const inset = topViewportInset(root, 100, 800);
    assert.equal(inset, 129);
    const marker = vehicleMarkerLayout({ x: 400, y: -200 }, { width: 800, height: 800 }, inset);
    assert.ok(marker.center.y + marker.tip.y >= 129);
    assert.ok(marker.center.y - marker.height / 2 > 121);
  } finally {
    vi.unstubAllGlobals();
  }
});

test('off-screen vehicle pointer follows every viewport edge', () => {
  const viewport = { width: 800, height: 600 };
  const cases = [
    { position: { x: 400, y: -300 }, edge: 'top' },
    { position: { x: 400, y: 900 }, edge: 'bottom' },
    { position: { x: -300, y: 300 }, edge: 'left' },
    { position: { x: 1100, y: 300 }, edge: 'right' },
    { position: { x: 1000, y: -200 }, edge: 'top-right' },
    { position: { x: -200, y: 800 }, edge: 'bottom-left' },
  ];
  for (const { position, edge } of cases) {
    const marker = vehicleMarkerLayout(position, viewport, 84);
    const towardVehicle = {
      x: position.x - viewport.width / 2,
      y: position.y - viewport.height / 2,
    };
    const cross = marker.direction.x * towardVehicle.y - marker.direction.y * towardVehicle.x;
    const dot = marker.direction.x * towardVehicle.x + marker.direction.y * towardVehicle.y;
    assert.ok(Math.abs(cross) < 0.0001, `${edge} pointer has the true bearing`);
    assert.ok(dot > 0, `${edge} pointer faces outward`);
    assert.ok(Math.abs(Math.hypot(marker.edge.x, marker.edge.y) - 28) < 0.0001);
    assert.ok(Math.abs(Math.hypot(marker.left.x, marker.left.y) - 28) < 0.0001);
    assert.ok(Math.abs(Math.hypot(marker.right.x, marker.right.y) - 28) < 0.0001);
    assert.ok(
      marker.center.x + marker.tip.x >= 8 &&
        marker.center.x + marker.tip.x <= viewport.width - 8 &&
        marker.center.y + marker.tip.y >= (position.y < 0 ? 84 : 8) &&
        marker.center.y + marker.tip.y <= viewport.height - 8,
      `${edge} pointer stays visible`,
    );
    assert.ok(
      marker.center.x >= marker.width / 2 &&
        marker.center.x <= viewport.width - marker.width / 2 &&
        marker.center.y >= marker.height / 2 &&
        marker.center.y <= viewport.height - marker.height / 2,
      `${edge} card stays visible`,
    );
  }
});
