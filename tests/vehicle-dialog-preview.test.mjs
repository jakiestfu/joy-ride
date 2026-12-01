import { test, expect } from 'vitest';
import { createRequire } from 'node:module';
import { VehiclePreview } from '../packages/ui/src/components/vehicle-preview/VehiclePreview.tsx';
import { VehiclePanel } from '../packages/ui/src/components/vehicle-dialog/VehiclePanel.tsx';
import { vehiclePresets } from '../packages/engine/src/vehicle/presets.ts';
import { availableVehicleTools } from '../packages/engine/src/vehicle/tools.ts';
import { defaultDriveSettings } from '../packages/engine/src/playground/runtime-options.ts';

const require = createRequire(new URL('../packages/ui/package.json', import.meta.url));
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const preset = vehiclePresets.porsche911997;

test('vehicle preview only shows tabs when there is a choice of states', () => {
  const render = (availableTools) =>
    renderToStaticMarkup(React.createElement(VehiclePreview, { preset, availableTools }));
  const idle = render([]);
  expect(idle).not.toContain('role="tablist"');
  expect(idle).toContain(`${preset.name} idle preview`);
  for (const [tool, label] of [
    ['boost', 'Boosting'],
    ['machineGun', 'Firing'],
    ['rocket', 'Rocket open'],
  ]) {
    const markup = render([tool]);
    expect(markup).toContain('role="tablist"');
    expect(markup.match(/role="tab"/g)).toHaveLength(2);
    expect(markup).toContain(`>${label}</button>`);
  }
});

test('tools-disabled vehicle panel retains boost and places its grid button before Next', () => {
  const markup = renderToStaticMarkup(
    React.createElement(VehiclePanel, {
      preset,
      presets: Object.values(vehiclePresets),
      tools: availableVehicleTools(undefined, false),
      options: defaultDriveSettings,
      showVehicleNames: false,
      onSelectPreset: () => {},
    }),
  );
  expect(markup).toContain('>Boosting</button>');
  expect(markup).not.toContain('>Firing</button>');
  const grid = markup.indexOf('aria-label="View all vehicles"');
  const next = markup.indexOf('aria-label="Next vehicle"');
  expect(grid).toBeGreaterThan(-1);
  expect(next).toBeGreaterThan(grid);
  expect(markup).not.toContain(preset.name);
});
