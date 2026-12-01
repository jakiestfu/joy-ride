import { test } from 'vitest';
test('machine gun regressions', async () => {
  {
    const [
      { SideMachineGuns },
      { Simulation },
      { vehiclePresets, machineGunProfile },
      { readControls },
      { clipSideWeaponPanels, drawSideWeaponMount, sideWeaponMuzzle },
    ] = await Promise.all([
      import('../packages/engine/src/rendering/weapons/side-machine-guns.ts'),
      import('../packages/engine/src/vehicle/simulation.ts'),
      import('../packages/engine/src/vehicle/presets.ts'),
      import('../packages/engine/src/input/keyboard.ts'),
      import('../packages/engine/src/rendering/weapons/side-weapon-mount.ts'),
    ]);
    for (const slot of [2, 3, 4, 5])
      if (!readControls(new Set([`Digit${slot}`])).slots.includes(slot))
        throw Error(`Numbered action ${slot} is not captured`);
    if (machineGunProfile(vehiclePresets.porsche911997).roundsPerSecond <= 0)
      throw Error('Preset rate of fire is invalid');
    const porsche = vehiclePresets.porsche911997;
    if (
      machineGunProfile(porsche).xM >= 0 ||
      sideWeaponMuzzle(porsche, 1).x <= machineGunProfile(porsche).xM ||
      sideWeaponMuzzle(porsche, 1).y <= porsche.geometry.widthM / 2
    )
      throw Error('Side guns are not mounted behind the center and inside the moving panels');
    const panel = {
      globalAlpha: 1,
      hardware: 0,
      painted: 0,
      save() {},
      restore() {},
      translate() {},
      rotate() {},
      scale() {},
      beginPath() {},
      rect() {},
      clip() {},
      roundRect() {},
      fill() {},
      stroke() {},
      createLinearGradient() {
        return { addColorStop() {} };
      },
      fillRect() {
        this.hardware++;
      },
      drawImage() {
        this.painted++;
      },
    };
    const sprite = {
      image: {},
      source: { x: 0, y: 0, width: 600, height: 300 },
      lengthM: porsche.geometry.lengthM,
      widthM: porsche.geometry.widthM,
    };
    const cutout = {
      rects: [],
      rule: null,
      beginPath() {},
      rect(...args) {
        this.rects.push(args);
      },
      clip(rule) {
        this.rule = rule;
      },
    };
    clipSideWeaponPanels(cutout, porsche, 28, sprite.lengthM, sprite.widthM, 1);
    if (
      cutout.rule !== 'evenodd' ||
      cutout.rects.length !== 3 ||
      cutout.rects[1][3] <= 0 ||
      cutout.rects[2][3] <= 0
    )
      throw Error('Opening weapons did not remove both panel textures from the car body');
    drawSideWeaponMount(panel, { x: 0, y: 0 }, 0, porsche, 28, 0.05, 'gun', 0, 1, sprite);
    const earlyHardware = panel.hardware;
    drawSideWeaponMount(panel, { x: 0, y: 0 }, 0, porsche, 28, 1, 'gun', 0, 1, sprite);
    if (earlyHardware !== 2 || panel.hardware <= earlyHardware + 2 || panel.painted !== 4)
      throw Error('Guns popped in before the panels uncovered them');
    const sim = new Simulation();
    sim.setPreset(vehiclePresets.porsche911997);
    const guns = new SideMachineGuns();
    const dt = 1 / 120;
    let volleys = 0;
    let impactCallbacks = 0;
    const step = (pressed, collide) => {
      sim.lastInput = { throttle: 0, steer: 0, action: false, machineGun: pressed };
      guns.step(
        dt,
        sim,
        collide,
        () => {
          volleys++;
        },
        () => {
          impactCallbacks++;
        },
      );
    };
    step(true);
    if (guns.state !== 'opening') throw Error('First press did not open side panels');
    for (let i = 0; i < 30; i++) step(false);
    if (guns.state !== 'closed' || guns.projectileCount || volleys)
      throw Error('A tap fired when the gun must be held through panel opening');
    guns.reset();
    for (let i = 0; i < 180; i++) step(true);
    if (guns.state !== 'active' || guns.projectileCount < 2)
      throw Error('Holding 2 did not fire after opening');
    let impacts = 0;
    for (let i = 0; i < 30; i++)
      step(true, (from, to) => {
        impacts++;
        return { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
      });
    if (impacts < 4 || guns.projectileCount !== 0 || impactCallbacks !== impacts)
      throw Error('Bullets did not stop and report their swept impacts');
    for (let i = 0; i < 35; i++) step(false);
    if (guns.state !== 'closed') throw Error('Guns did not retract after release');
    console.log('Hold-only firing, twin projectiles, swept impacts, and weapon keys passed.');
  }
});
