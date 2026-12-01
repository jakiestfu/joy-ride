import { test, vi } from 'vitest';
test('vehicle popover regressions', async () => {
  {
    const [
      {
        listVehiclePresets,
        getVehiclePreset,
        copyVehiclePreset,
        saveVehiclePreset,
        deleteVehiclePreset,
        isOverriddenVehicle,
        parseVehiclePreset,
      },
      { vehicleStats },
      { placeVehicleModal },
    ] = await Promise.all([
      import('../packages/engine/src/vehicle/catalog.ts'),
      import('../packages/engine/src/vehicle/stats.ts'),
      import('../packages/ui/src/components/vehicle-dialog/placement.ts'),
    ]);
    const { shadowCss } = await import('../packages/ui/src/components/ui/shadow-css.ts');
    const isolatedCss =
      shadowCss(`@property --tw-border-style { syntax: "*"; inherits: false; initial-value: solid; }
    @property --tw-translate-x { syntax: "*"; inherits: false; initial-value: 0; }
    @property --tw-font-weight { syntax: "*"; inherits: false; }
    @property --tw-inherited { syntax: "*"; inherits: true; initial-value: 1; }`);
    const localDefaults = isolatedCss.slice(isolatedCss.lastIndexOf('@layer properties'));
    if (
      !localDefaults.includes('--tw-border-style:solid;') ||
      !localDefaults.includes('--tw-translate-x:0;') ||
      localDefaults.includes('--tw-font-weight:') ||
      localDefaults.includes('--tw-inherited:')
    )
      throw new Error(
        'Shadow controls must initialize Tailwind defaults locally without overriding inherited or unset values.',
      );
    const presets = listVehiclePresets();
    if (
      presets[0]?.id !== 'porsche-911-997' ||
      presets.some((preset) => preset.id === 'default' || preset.id === 'kart')
    )
      throw new Error('The Porsche must be the first built-in car; legacy presets must be absent.');
    const storage = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => {
        storage.set(key, value);
      },
    });
    const editedBuiltIn = structuredClone(presets[0]);
    editedBuiltIn.massKg += 100;
    saveVehiclePreset(editedBuiltIn);
    if (
      !isOverriddenVehicle(editedBuiltIn.id) ||
      getVehiclePreset(editedBuiltIn.id)?.massKg !== editedBuiltIn.massKg ||
      listVehiclePresets().length !== presets.length
    )
      throw new Error('Editing a built-in should override it in place.');
    deleteVehiclePreset(editedBuiltIn.id);
    if (
      isOverriddenVehicle(editedBuiltIn.id) ||
      getVehiclePreset(editedBuiltIn.id)?.massKg !== presets[0].massKg
    )
      throw new Error('Restoring a built-in should reveal the shipped preset.');
    const custom = copyVehiclePreset(presets[0]);
    custom.massKg = 1440;
    custom.geometry.frontAxleXM = 1.13;
    custom.geometry.rearAxleXM = -1.22;
    custom.geometry.wheelbaseM = 2.35;
    custom.lights = { headlights: { xM: 1.72, yM: 0.61 }, taillights: { xM: -1.92, yM: 0.64 } };
    saveVehiclePreset(custom);
    if (
      getVehiclePreset(custom.id)?.massKg !== 1440 ||
      listVehiclePresets().length !== presets.length + 1
    )
      throw new Error('Custom vehicle was not saved to browser storage.');
    if (parseVehiclePreset(JSON.parse(JSON.stringify(custom))).geometry.frontAxleXM !== 1.13)
      throw new Error('Vehicle JSON did not preserve tire placement.');
    if (
      getVehiclePreset(custom.id).lights.headlights.xM !== 1.72 ||
      parseVehiclePreset(JSON.parse(JSON.stringify(custom))).lights.taillights.yM !== 0.64
    )
      throw new Error('Vehicle storage and JSON must preserve editable light points.');
    try {
      parseVehiclePreset({ ...custom, engineForceN: Infinity });
      throw new Error('Invalid physics was accepted.');
    } catch (error) {
      if (error.message === 'Invalid physics was accepted.') throw error;
    }
    deleteVehiclePreset(custom.id);
    if (getVehiclePreset(custom.id)) throw new Error('Custom vehicle was not deleted.');
    delete globalThis.localStorage;
    const ratings = presets.map((preset) => vehicleStats(preset, presets));
    const labels = ['Speed', 'Acceleration', 'Handling', 'Drift', 'Braking'];
    for (const [index, stats] of ratings.entries()) {
      if (
        stats.length !== labels.length ||
        stats.some(
          (stat, position) =>
            stat.label !== labels[position] ||
            !Number.isFinite(stat.value) ||
            stat.value < 20 ||
            stat.value > 100,
        )
      )
        throw new Error(`Invalid vehicle ratings for ${presets[index].id}`);
    }
    for (const label of labels) {
      if (!ratings.some((stats) => stats.find((stat) => stat.label === label)?.value === 100))
        throw new Error(`No vehicle reaches the top of the ${label} rating`);
    }
    for (const viewport of [
      { width: 1280, height: 720 },
      { width: 390, height: 844 },
      { width: 740, height: 320 },
    ]) {
      for (const size of [undefined, { width: 840, height: 680 }, { width: 1080, height: 700 }]) {
        const centered = placeVehicleModal(viewport, size);
        if (
          centered.left !== (viewport.width - centered.width) / 2 ||
          centered.top !== (viewport.height - centered.height) / 2
        )
          throw new Error('Pause menu must open at the center for every tab and viewport.');
        for (const offset of [
          { x: -10000, y: -10000 },
          { x: 10000, y: 10000 },
          { x: 70, y: -25 },
        ]) {
          const moved = placeVehicleModal(viewport, size, offset);
          if (
            moved.left < 14 ||
            moved.top < 14 ||
            moved.left + moved.width > viewport.width - 14 ||
            moved.top + moved.height > viewport.height - 14
          )
            throw new Error('Dragging or resizing moved the pause menu outside the viewport.');
        }
      }
    }
    const moved = placeVehicleModal({ width: 1280, height: 720 }, undefined, { x: 70, y: -25 });
    if (moved.left !== 470 || moved.top !== 55)
      throw new Error('Pause menu drag must follow the pointer exactly before reaching an edge.');
    console.log(`${presets.length} vehicle profiles have comparable, bounded ratings.`);
    console.log(
      'Centered pause menu, drag offsets, editor/embed sizes, mobile and resize bounds passed.',
    );
  }
});
