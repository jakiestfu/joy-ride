import { test } from 'vitest';
test('handling regressions', async () => {
  const errors = [];
  const tickFor = (sim, controls, seconds) => {
    for (let step = 0; step < seconds * 120; step++) sim.tick(controls, 1 / 120, null);
  };
  const angleDifference = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
  const check = (condition, message) => {
    if (!condition) errors.push(message);
  };
  const turnRadius = ([a, b, c]) => {
    const distance = (first, second) => Math.hypot(first.x - second.x, first.y - second.y);
    const twiceArea = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
    return (distance(a, b) * distance(b, c) * distance(c, a)) / (2 * twiceArea);
  };
  {
    const [
      { Simulation, magnitude, v },
      { vehiclePresets },
      { wheelVisualSize, wheelOuterExtent },
    ] = await Promise.all([
      import('../packages/engine/src/vehicle/simulation.ts'),
      import('../packages/engine/src/vehicle/presets.ts'),
      import('../packages/engine/src/vehicle/wheel-visual.ts'),
    ]);
    console.log(
      'Preset                          coast slip  powered slip  drift speed  wheel reveal',
    );
    for (const preset of Object.values(vehiclePresets)) {
      let coastSlip = 0,
        poweredSlip = 0;
      for (const initialSpeed of [16, 24, 32]) {
        for (const throttle of [0, 1]) {
          const sim = new Simulation();
          sim.setPreset(preset);
          sim.body.velocity = v(initialSpeed, 0);
          tickFor(sim, { throttle, steer: 1, action: false }, 1);
          const travelAngle = Math.atan2(sim.body.velocity.y, sim.body.velocity.x);
          const slip = Math.abs(angleDifference(sim.body.angle, travelAngle));
          if (throttle) poweredSlip = Math.max(poweredSlip, slip);
          else coastSlip = Math.max(coastSlip, slip);
          check(
            slip < 0.38,
            `${preset.id}: ${initialSpeed} m/s, throttle ${throttle}, slip ${slip.toFixed(2)} rad`,
          );
          check(
            travelAngle > 0.35,
            `${preset.id}: ${initialSpeed} m/s, throttle ${throttle}, did not turn`,
          );
          check(!sim.car.fastDrifting, `${preset.id}: normal corner triggered a drift`);
          check(!sim.car.donuting, `${preset.id}: highway turn entered donut mode`);
          check(Number.isFinite(magnitude(sim.body.velocity)), `${preset.id}: non-finite velocity`);
        }
      }
      const drift = new Simulation();
      drift.setPreset(preset);
      drift.body.velocity = v(12, 0);
      tickFor(drift, { throttle: 1, steer: 1, action: true }, 0.35);
      const driftSpeed = magnitude(drift.body.velocity);
      check(
        drift.car.fastDrifting && drift.car.drifting && driftSpeed > 10,
        `${preset.id}: handbrake did not enter the shared fast drift`,
      );
      tickFor(drift, { throttle: 1, steer: 1, action: false }, 0.35);
      check(
        !drift.car.fastDrifting && !drift.car.drifting,
        `${preset.id}: releasing Space did not return to base handling`,
      );
      const steeringRelease = new Simulation();
      steeringRelease.setPreset(preset);
      steeringRelease.body.velocity = v(20, 0);
      tickFor(steeringRelease, { throttle: 1, steer: 1, action: false }, 0.2);
      tickFor(steeringRelease, { throttle: 1, steer: 0, action: false }, 0.2);
      const frontAngle = Math.abs(steeringRelease.car.tires.find((tire) => tire.front).angle);
      check(
        frontAngle < 0.025,
        `${preset.id}: steering stayed at ${frontAngle.toFixed(3)} rad after release`,
      );
      const donut = new Simulation();
      donut.setPreset(preset);
      let lap = null,
        maxDonutRadius = 0;
      const donutPoints = [];
      for (let step = 0; step < 8 * 120; step++) {
        donut.tick({ throttle: 1, steer: 1, action: false }, 1 / 120, null);
        if ([359, 539, 719].includes(step)) donutPoints.push({ ...donut.body.position });
        const radius = magnitude(donut.body.position);
        maxDonutRadius = Math.max(maxDonutRadius, radius);
        if (!lap && donut.body.angle >= Math.PI * 2) lap = { seconds: (step + 1) / 120, radius };
      }
      check(
        donut.car.donuting && lap && lap.seconds < 6,
        `${preset.id}: holding accelerate and left did not complete a donut`,
      );
      check(
        lap && lap.radius < 5 && maxDonutRadius < 13,
        `${preset.id}: donut widened beyond a compact circle`,
      );
      check(
        donut.car.tires
          .filter((tire) => !tire.front)
          .every((tire) => tire.spinning && tire.skidding),
        `${preset.id}: donut did not spin and mark both rear tires`,
      );
      const donutTurnRadius = turnRadius(donutPoints);
      tickFor(donut, { throttle: 0, steer: 0, action: false }, 0.2);
      check(!donut.car.donuting, `${preset.id}: donut did not exit when the keys were released`);
      for (const steer of [-1, 1]) {
        const reverse = new Simulation();
        reverse.setPreset(preset);
        let maximumSpeed = 0,
          maximumSpin = 0;
        const reversePoints = [];
        for (let step = 0; step < 6 * 120; step++) {
          reverse.tick({ throttle: -1, steer, action: false }, 1 / 120, null);
          if ([359, 539, 719].includes(step)) reversePoints.push({ ...reverse.body.position });
          maximumSpeed = Math.max(maximumSpeed, magnitude(reverse.body.velocity));
          maximumSpin = Math.max(maximumSpin, Math.abs(reverse.body.spin));
        }
        check(
          maximumSpeed <= (preset.maxReverseSpeedMps ?? 7) + 0.15,
          `${preset.id}: reverse exceeded its speed limit`,
        );
        const reverseTurnRadius = turnRadius(reversePoints);
        check(
          maximumSpin <= 2.1 && Math.abs(reverseTurnRadius / donutTurnRadius - 1) < 0.04,
          `${preset.id}: reverse radius ${reverseTurnRadius.toFixed(2)} m differs from donut ${donutTurnRadius.toFixed(2)} m`,
        );
        check(
          Math.sign(reverse.body.angle) === -steer,
          `${preset.id}: reverse steering turned the wrong way`,
        );
      }
      let reveal = 'canvas';
      if (preset.image?.wheelEdgeHalfWidthM) {
        const { length, width } = wheelVisualSize(preset);
        const values = drift.car.tires.map((tire) => {
          const bodyEdge = tire.front
            ? preset.image.wheelEdgeHalfWidthM.front
            : preset.image.wheelEdgeHalfWidthM.rear;
          const outerTire = wheelOuterExtent(Math.abs(tire.local.y), length, width, 0);
          const exposed = outerTire - bodyEdge;
          check(
            exposed >= 0.025 && exposed <= 0.07,
            `${preset.id}: ${tire.front ? 'front' : 'rear'} tire reveal ${exposed.toFixed(3)} m`,
          );
          if (tire.front) {
            const fullLock =
              wheelOuterExtent(Math.abs(tire.local.y), length, width, preset.maxSteerAngleRad) -
              bodyEdge;
            check(
              fullLock >= 0.09 && fullLock <= 0.18,
              `${preset.id}: full-lock tire reveal ${fullLock.toFixed(3)} m`,
            );
          }
          return exposed;
        });
        for (const axle of [true, false]) {
          const pair = drift.car.tires.filter((tire) => tire.front === axle);
          check(
            pair.length === 2 &&
              Math.abs(pair[0].local.x - pair[1].local.x) < 1e-9 &&
              Math.abs(pair[0].local.y + pair[1].local.y) < 1e-9,
            `${preset.id}: ${axle ? 'front' : 'rear'} wheel centers are asymmetric`,
          );
        }
        reveal = `${(Math.min(...values) * 100).toFixed(1)}–${(Math.max(...values) * 100).toFixed(1)} cm`;
      }
      console.log(
        `${preset.id.padEnd(31)} ${((coastSlip * 180) / Math.PI).toFixed(1).padStart(5)}°` +
          `       ${((poweredSlip * 180) / Math.PI).toFixed(1).padStart(5)}°` +
          `       ${driftSpeed.toFixed(1).padStart(5)}       ${reveal}`,
      );
    }
  }
  if (errors.length) {
    console.error(`\n${errors.length} handling check(s) failed:\n${errors.join('\n')}`);
    throw new Error('Regression assertions failed; see diagnostics above.');
  } else {
    console.log('\nHandling and wheel alignment checks passed.');
  }
});
