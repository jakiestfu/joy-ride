import { test } from 'vitest';
test('liquid regressions', async () => {
  {
    const [
      { GroundLiquids, tireSplatterDirection },
      { EnterZones },
      { Car, Simulation },
      { TirePaint, mixTireColors },
      { liquidConfig, liquidFamily, liquidFinishes },
      { DomCollisions },
      { Odometer, formatDistancePixels, formatFullDistancePixels },
      { applyVehicleLiquidContacts },
      { VehicleEntity },
      { VehicleStatusEffects },
    ] = await Promise.all([
      import('../packages/engine/src/rendering/fluid/ground-liquids.ts'),
      import('../packages/engine/src/physics/zones/enter-zones.ts'),
      import('../packages/engine/src/vehicle/simulation.ts'),
      import('../packages/engine/src/rendering/marks/tire-paint.ts'),
      import('../packages/engine/src/physics/liquid/liquid-config.ts'),
      import('../packages/engine/src/physics/dom-collisions.ts'),
      import('../packages/engine/src/vehicle/odometer.ts'),
      import('../packages/engine/src/rendering/vehicle/vehicle-liquid-contact.ts'),
      import('../packages/engine/src/vehicle/vehicle-entity.ts'),
      import('../packages/engine/src/vehicle/status-effects.ts'),
    ]);
    if (
      !(
        liquidConfig.mud.thickness > liquidConfig.oil.thickness &&
        liquidConfig.oil.thickness > liquidConfig.paint.thickness &&
        liquidConfig.paint.thickness > liquidConfig.water.thickness
      ) ||
      liquidConfig.oil.minimumGrip >= liquidConfig.paint.minimumGrip ||
      liquidConfig.water.alpha >= liquidConfig.paint.alpha
    )
      throw Error('Liquid materials lost their thickness, opacity or grip differences');
    // Visual variants reuse contact, ignition and tire coating families.
    for (const [variant, family] of [
      ['iridescent-oil', 'oil'],
      ['clear-water', 'water'],
      ['wet-clay', 'mud'],
    ]) {
      if (
        liquidFamily(variant) !== family ||
        liquidConfig[variant].minimumGrip !== liquidConfig[family].minimumGrip ||
        liquidFinishes[variant].fineSpray !== 1
      )
        throw Error(`Liquid variant ${variant} lost its physical family or fine spray`);
      const variantPool = new GroundLiquids();
      variantPool.fields = [
        {
          id: 99,
          kind: variant,
          color: liquidConfig[variant].color,
          center: { x: 0, y: 0 },
          pixelsPerMeter: 100,
          extentM: 4,
          fluid: { densityAt: () => 0.8 },
        },
      ];
      const contact = variantPool.sampleContact({ x: 0, y: 0 });
      if (
        !contact.materials.includes(variant) ||
        contact.paints.length !== 1 ||
        !contact.paints[0].material
      )
        throw Error(`Liquid variant ${variant} lost washing or tire pickup`);
    }
    const { colorToPigment, pigmentToColor } =
      await import('../packages/engine/src/rendering/fluid/pigment-color.ts');
    for (const color of [
      [224, 49, 57],
      [237, 202, 54],
      [57, 91, 224],
      [245, 245, 238],
      [0, 0, 0],
      [255, 255, 255],
      [30, 130, 80],
    ]) {
      const roundtrip = pigmentToColor(colorToPigment(color));
      if (roundtrip.some((value, channel) => Math.abs(value - color[channel]) > 0.001))
        throw Error('Unmixed paint changed pigment color');
    }
    const yellowPigment = colorToPigment([237, 202, 54]),
      bluePigment = colorToPigment([57, 91, 224]);
    const greenMix = pigmentToColor(
      yellowPigment.map((value, channel) => (value + bluePigment[channel]) * 0.5),
    );
    if (greenMix[1] <= greenMix[0] * 1.2 || greenMix[1] <= greenMix[2] * 1.2)
      throw Error('Yellow and blue paint no longer mix green');
    // New paint of a different color joins the existing mixing field and samples locally.
    const mixingPools = new GroundLiquids();
    let pouredColor = null;
    const mixingField = {
      kind: 'concept-paint',
      color: [224, 49, 57],
      center: { x: 0, y: 0 },
      extentM: 8,
      pixelsPerMeter: 100,
      resolution: 192,
      poured: 10,
      fluid: {
        pour: (...args) => {
          pouredColor = args[5];
        },
        densityAt: () => 0.8,
        colorAt: () => [20, 140, 60],
      },
    };
    mixingPools.fields = [mixingField];
    mixingPools.create = () => {
      throw Error('Overlapping paint colors created separate non-mixing fields');
    };
    mixingPools.deposit(
      'concept-paint',
      [237, 202, 54],
      { x: 10, y: 0 },
      100,
      0.1,
      { x: 0, y: 0 },
      0.34,
      0,
    );
    if (
      pouredColor?.join(',') !== '237,202,54' ||
      mixingPools.sampleContact({ x: 0, y: 0 }).paints[0].color !== 'rgb(20 140 60)'
    )
      throw Error('Paint source color or local mixed-pigment pickup was lost');
    // Tire transfer retains material optics and a distance-based tread phase.
    const { liquidResidue, liquidConceptMaterials } =
      await import('../packages/engine/src/physics/liquid/liquid-config.ts');
    const { drawLiquidTread } =
      await import('../packages/engine/src/rendering/fluid/liquid-tread.ts');
    for (const materialKind of Object.keys(liquidConceptMaterials)) {
      const residue = liquidResidue(materialKind);
      if (!Object.values(residue).every(Number.isFinite) || residue.pitchM <= 0)
        throw Error(`Invalid residue controls for ${materialKind}`);
      const transfer = new TirePaint();
      transfer.touch(0, { color: 'rgb(40 50 60)', opacity: 0.9, distanceM: 10, material: residue });
      transfer.track(0, { x: 0, y: 0 }, 0, 0.25, 40);
      transfer.step([0.5]);
      transfer.track(0, { x: 20, y: 0 }, 0, 0.25, 40);
      const mark = transfer.marks.at(-1);
      if (mark.material !== residue || Math.abs(mark.phaseM) > 1e-9 || mark.wetness !== 0.95)
        throw Error('Liquid optics or rolling phase lost during tire pickup');
      const fresh = transfer.coating(0).opacity;
      transfer.step([5]);
      if (transfer.coating(0).opacity >= fresh) throw Error('Liquid tire coating failed to drain');
      const state = transfer.captureState();
      transfer.reset();
      transfer.restoreState(state);
      if (transfer.coating(0).material.gloss !== residue.gloss)
        throw Error('Tread material failed checkpoint restore');
    }
    // The same distance produces the same rubber-mold stamps at different frame rates.
    function treadRows(parts) {
      let fills = 0;
      const c = new Proxy(
        {},
        { get: (_, name) => (name === 'fill' ? () => fills++ : () => undefined), set: () => true },
      );
      const material = {
        ...liquidResidue('oil'),
        breakup: 0,
        gloss: 0,
        iridescence: 0,
        grain: 0,
        emission: 0,
        film: 0,
      };
      for (let part = 0; part < parts; part++) {
        const x = (part * 40) / parts;
        drawLiquidTread(
          c,
          {
            color: '#222',
            opacity: 1,
            from: { x, y: 0 },
            point: { x: x + 40 / parts, y: 0 },
            widthM: 0.25,
            angle: 0,
            phaseM: x / 40,
            wetness: 1,
            material,
          },
          { x, y: 0 },
          { x: x + 40 / parts, y: 0 },
          8,
          40,
        );
      }
      return fills;
    }
    if (Math.abs(treadRows(1) - treadRows(20)) > 4 || treadRows(1) < 20)
      throw Error('Tread pattern changed with frame segmentation or became a solid ribbon');
    const burnoutThrow = tireSplatterDirection(true, 0, 0, { x: 0, y: 0 }, { x: -1, y: 0 });
    const slidingBurnoutThrow = tireSplatterDirection(true, 0, 0, { x: 0, y: 10 }, { x: 0, y: -1 });
    const screechThrow = tireSplatterDirection(false, 0, 0, { x: 0, y: 5 }, { x: 1, y: 0 });
    const angledScreechThrow = tireSplatterDirection(false, 0, 0, { x: 5, y: 5 }, { x: -1, y: 0 });
    if (
      burnoutThrow.x > -0.99 ||
      Math.abs(burnoutThrow.y) > 0.01 ||
      slidingBurnoutThrow.x >= -0.25 ||
      slidingBurnoutThrow.y >= -0.2 ||
      screechThrow.y > -0.99 ||
      Math.abs(screechThrow.x) > 0.01 ||
      angledScreechThrow.x >= -0.3 ||
      angledScreechThrow.y >= -0.5
    )
      throw Error('Burnout and lateral screech paint travelled in the wrong directions');
    const { liquidSpray } = await import('../packages/engine/src/rendering/fluid/liquid-spray.ts');
    const spraySample = (thickness) => {
      let seed = 201;
      const random = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      return liquidSpray({ x: 0, y: 0 }, { x: 1, y: 0 }, 3, 12000, 1.6, thickness, random);
    };
    const mist = spraySample(0.14),
      thick = spraySample(0.98);
    if (
      mist.some((drop) => drop.x <= 0 || !Number.isFinite(drop.y)) ||
      mist.filter((drop) => drop.radius < 0.5).length < mist.length * 0.9 ||
      thick.filter((drop) => drop.radius > 0.5).length <=
        mist.filter((drop) => drop.radius > 0.5).length ||
      Math.max(...thick.map((drop) => drop.x)) >= Math.max(...mist.map((drop) => drop.x))
    )
      throw Error(
        'Spray lost directional fine droplets, viscosity-dependent heavy drops, or throw distance',
      );
    // A tire may drag paint near a field edge without enlarging the puddle.
    const liquids = new GroundLiquids();
    let drags = 0;
    const field = {
      id: 1,
      kind: 'paint',
      color: [57, 91, 224],
      center: { x: 0, y: 0 },
      pixelsPerMeter: 100,
      resolution: 192,
      extentM: 4,
      poured: 10,
      burnRemaining: 0,
      burnElapsed: 0,
      burnSources: [],
      fluid: {
        captureContacts() {},
        mayIntersect: () => true,
        densityAt: () => 0.5,
        drag: () => drags++,
        step() {},
        zoomOut: () => {
          throw Error('Tire contact resized a paint puddle');
        },
      },
    };
    liquids.fields = [field];
    liquids.step(1 / 30, [{ point: { x: 140, y: 0 }, velocity: { x: 100, y: 0 }, radiusPx: 5 }]);
    if (drags !== 1 || field.extentM !== 4)
      throw Error('Tire contact did not deform paint at a fixed scale');
    let sprayEnergy = 0;
    field.fluid.spray = (_point, _direction, _radius, _amount, energy) => {
      sprayEnergy = energy;
    };
    liquids.splatter(0, { x: 140, y: 0 }, { x: -1, y: 0 }, 5, 1, false, 1.6);
    if (sprayEnergy !== 1.6) throw Error('Tire entry speed did not reach the liquid spray');
    const poolPaint = liquids.wheelContacts[0]?.paint;
    if (
      poolPaint?.color !== 'rgb(57 91 224)' ||
      Math.abs(poolPaint.opacity - liquidConfig.paint.alpha) > 0.001
    )
      throw Error('Fresh tire paint does not match the puddle color and opacity');
    if (liquids.wheelContacts[0].paints[0]?.id !== 'liquid:1')
      throw Error('Fresh puddle should keep its own pigment identity');
    let oilDisposed = false;
    let consumed = false;
    const burningOil = new GroundLiquids();
    burningOil.fields = [
      {
        id: 2,
        kind: 'oil',
        color: [5, 8, 9],
        center: { x: 0, y: 0 },
        pixelsPerMeter: 100,
        resolution: 192,
        extentM: 4,
        poured: 10,
        fluid: {
          captureContacts() {},
          densityAt: () => (consumed ? 0 : 1),
          captureFuel: () => new Float32Array(192 * 192).fill(consumed ? 0 : 1),
          step: (_dt, _rate, _points, fire) => {
            if (fire?.complete) consumed = true;
          },
          dispose: () => {
            oilDisposed = true;
          },
        },
      },
    ];
    burningOil.igniteAt({ x: 0, y: 0 });
    for (let i = 0; i < 10; i++) burningOil.step(1 / 30);
    if (!burningOil.burningMasks().length) throw Error('Oil did not emit its full burning surface');
    for (let i = 0; i < Math.ceil((liquidConfig.oil.burnSeconds + 5) * 30); i++)
      burningOil.step(1 / 30);
    if (!oilDisposed || burningOil.fields.length)
      throw Error('Exhausted oil did not release its empty GPU field');
    const oilPaint = { color: 'rgb(5 8 9)', opacity: 0.95, distanceM: 30 };
    const paint = new TirePaint();
    paint.touch(1, oilPaint);
    paint.track(1, { x: 0, y: 0 }, 0, 0.2, 40);
    if (
      paint.coating(0) ||
      paint.coating(2) ||
      paint.coating(3) ||
      paint.marks[0]?.opacity > oilPaint.opacity
    )
      throw Error('Paint leaked to an untouched tire or darkened beyond the source');
    const freshPaint = paint.coating(1).remaining;
    const firstMarkOpacity = paint.marks[0].opacity;
    paint.step([0, 0, 0, 0]);
    if (paint.coating(1).remaining !== freshPaint || paint.marks[0].opacity !== firstMarkOpacity)
      throw Error('Stationary tire coating or deposited mark changed');
    paint.step([0, freshPaint / 2, 0, 0]);
    paint.track(1, { x: 10, y: 0 }, 0, 0.2, 40);
    if (
      Math.abs(paint.coating(1).remaining - freshPaint / 2) > 0.001 ||
      paint.marks[0].opacity !== firstMarkOpacity ||
      Math.abs(paint.marks[1].opacity - firstMarkOpacity / 2) > 0.001 ||
      paint.marks[1].from.x !== 0 ||
      paint.marks[1].point.x !== 10
    )
      throw Error('The tire coating should weaken with travel, not its earlier marks');
    paint.step([0, freshPaint / 2, 0, 0]);
    if (paint.coating(1) || paint.marks.length !== 2 || paint.marks[0].opacity !== firstMarkOpacity)
      throw Error('Depleted tire coating erased the marks already deposited');
    paint.touch(0, oilPaint);
    const marksBeforeWash = paint.marks.length;
    paint.wash(0);
    if (paint.coating(0) || paint.marks.length !== marksBeforeWash)
      throw Error('Water did not clean only the tire while preserving road marks');
    const red = 'rgb(224 49 57)';
    const yellow = 'rgb(237 202 54)';
    const blueColor = 'rgb(57 91 224)';
    const redYellow = mixTireColors(red, yellow);
    const yellowBlue = mixTireColors(yellow, blueColor);
    const redBlue = mixTireColors(red, blueColor);
    const components = (color) => color.match(/\d+/g).map(Number);
    const [ryR, ryG, ryB] = components(redYellow);
    const [ybR, ybG, ybB] = components(yellowBlue);
    const [rbR, rbG, rbB] = components(redBlue);
    if (!(ryR > ryG && ryG > ryB && ybG > ybR && ybG > ybB && rbB > rbG && rbR > rbG))
      throw Error('Artist paint hues did not produce orange, green and purple');
    const paintedTire = new TirePaint();
    paintedTire.touch(2, { color: 'rgb(224 49 57)', opacity: 0.82, distanceM: 30 });
    paintedTire.touch(2, null);
    paintedTire.touch(2, { color: 'rgb(57 91 224)', opacity: 0.82, distanceM: 30 });
    paintedTire.touch(2, { color: 'rgb(57 91 224)', opacity: 0.82, distanceM: 30 });
    if (
      paintedTire.coating(2)?.color !== redBlue ||
      paintedTire.coating(2)?.remaining !== 30 ||
      paintedTire.coating(1)
    )
      throw Error('Only the tire that picked up both paints should be purple');
    paintedTire.step([0, 0, 15, 0]);
    paintedTire.track(2, { x: 10, y: 0 }, 0, 0.2, 40);
    if (
      paintedTire.marks[0]?.color !== redBlue ||
      Math.abs(paintedTire.marks[0].opacity - 0.41) > 0.01
    )
      throw Error('Mixed paint did not wear off over the same 30 meters as oil');
    paintedTire.pauseTrack(2);
    paintedTire.track(2, { x: 40, y: 0 }, 0, 0.2, 40);
    if (paintedTire.marks.at(-1)?.from.x !== 40 || !paintedTire.coating(2))
      throw Error('A tire trail crossed a puddle or lost its coating while inside');
    const layeredTire = new TirePaint();
    const blue = { color: 'rgb(57 91 224)', opacity: 1, distanceM: 30 };
    const green = { color: 'rgb(41 164 91)', opacity: 1, distanceM: 30 };
    layeredTire.touch(0, blue);
    layeredTire.step([7.5]);
    layeredTire.touch(0, green);
    layeredTire.touch(0, green);
    if (
      layeredTire.coating(0)?.color !== mixTireColors(blue.color, green.color, 0.75, 1) ||
      layeredTire.coating(0)?.opacity !== 1 ||
      layeredTire.coating(1)
    )
      throw Error('Fresh green did not mix with 75% remaining blue on only one tire');
    layeredTire.step([7.5]);
    layeredTire.track(0, { x: 0, y: 0 }, 0, 0.2, 40);
    if (
      layeredTire.marks[0]?.color !== mixTireColors(blue.color, green.color, 0.5, 0.75) ||
      Math.abs(layeredTire.marks[0].opacity - 0.75) > 0.001
    )
      throw Error('Blue and green pigments did not deplete independently with distance');
    layeredTire.step([15]);
    if (
      layeredTire.coating(0)?.color !== green.color ||
      Math.abs(layeredTire.coating(0).opacity - 0.25) > 0.001
    )
      throw Error('The older blue pigment did not wear out before the green');
    const mixedTire = new TirePaint();
    for (const [id, color] of [
      ['red', red],
      ['yellow', yellow],
      ['blue', blueColor],
      ['purple', 'rgb(142 55 178)'],
      ['white', 'rgb(240 239 226)'],
    ])
      mixedTire.touch(0, { id, color, opacity: 1, distanceM: 30 });
    if (!mixedTire.coating(0)?.color || mixedTire.coating(1))
      throw Error('One tire did not retain five independently keyed pigments');
    const contactVehicle = new VehicleEntity('paint-test', new Simulation());
    contactVehicle.tirePaint.touch(0, { id: 'red', color: red, opacity: 1, distanceM: 30 });
    const yellowContact = {
      materials: ['paint'],
      splashFieldId: 2,
      paint: { id: 'liquid:2', color: yellow, opacity: 1, distanceM: 30 },
      paints: [{ id: 'liquid:2', color: yellow, opacity: 1, distanceM: 30 }],
    };
    applyVehicleLiquidContacts(
      contactVehicle,
      [yellowContact],
      [{ x: 0, y: 0 }],
      0,
      40,
      true,
      true,
    );
    if (
      contactVehicle.tirePaint.marks[0]?.color !== redYellow ||
      !contactVehicle.tirePaint.marks[0]?.overPuddle
    )
      throw Error('Red on the tire did not leave orange tread inside fresh yellow');
    contactVehicle.tirePaint.step([15]);
    applyVehicleLiquidContacts(
      contactVehicle,
      [yellowContact],
      [{ x: 15, y: 0 }],
      0,
      40,
      true,
      true,
    );
    const fadingOrange = components(contactVehicle.tirePaint.coating(0).color);
    if (fadingOrange[1] <= ryG) throw Error('Older red pigment did not fade toward fresh yellow');
    contactVehicle.tirePaint.step([15]);
    const blueContact = {
      materials: ['paint'],
      splashFieldId: 3,
      paint: { id: 'liquid:3', color: blueColor, opacity: 1, distanceM: 30 },
      paints: [{ id: 'liquid:3', color: blueColor, opacity: 1, distanceM: 30 }],
    };
    applyVehicleLiquidContacts(contactVehicle, [blueContact], [{ x: 30, y: 0 }], 0, 40, true, true);
    const greenAfterBlue = components(contactVehicle.tirePaint.coating(0).color);
    if (!(greenAfterBlue[1] > greenAfterBlue[0] && greenAfterBlue[1] > greenAfterBlue[2]))
      throw Error('Yellow still on the tire did not turn green on entering fresh blue');
    const cleanVehicle = new VehicleEntity('yellow-test', new Simulation());
    applyVehicleLiquidContacts(cleanVehicle, [yellowContact], [{ x: 0, y: 0 }], 0, 40, true, true);
    if (cleanVehicle.tirePaint.marks.length)
      throw Error('A matching single-color tread should be hidden within its puddle');
    field.fluid.densityAt = () => 0;
    liquids.step(1 / 30, [{ point: { x: 140, y: 0 }, velocity: { x: 0, y: 0 }, radiusPx: 5 }]);
    if (liquids.wheelContacts[0].paints.length)
      throw Error('Splatter or old tread was treated as fresh liquid paint');
    const zonesWithPaint = Object.create(DomCollisions.prototype);
    zonesWithPaint.paintSurfaces = new Map();
    zonesWithPaint.liquidBackings = new Map();
    zonesWithPaint.liquidElements = [
      {
        rect: { x: 0, y: 0, width: 20, height: 20 },
        source: { color: '#b94d3e', opacity: 0.6, distanceM: 30 },
        geometry: {
          shape: {
            width: 20,
            height: 20,
            corners: Array.from({ length: 4 }, () => ({ x: 0, y: 0 })),
          },
          box: { center: { x: 10, y: 10 }, halfX: { x: 10, y: 0 }, halfY: { x: 0, y: 10 } },
        },
      },
    ];
    const painted = zonesWithPaint.tirePaintAt([
      { x: 5, y: 5 },
      { x: 25, y: 5 },
    ]);
    if (painted[0]?.color !== '#b94d3e' || painted[0]?.opacity !== 0.6 || painted[1])
      throw Error('Paint attribute did not target the individual contact point');
    const zones = new EnterZones();
    let entries = 0;
    zones.update([1], () => entries++);
    zones.update([1], () => entries++);
    zones.update([], () => entries++);
    zones.update([1], () => entries++);
    if (entries !== 2) throw Error('Drive-over zone did not re-arm after exit');
    const car = new Car();
    car.coatWithOil();
    if (Math.abs(car.oilGripFactor - 0.28) > 0.001) throw Error('Oil did not reduce grip');
    car.advanceOil(0);
    if (car.oilGripFactor !== 0.28) throw Error('Oil recovered without travel');
    car.advanceOil(15);
    if (Math.abs(car.oilGripFactor - 0.64) > 0.01) throw Error('Oil did not recover linearly');
    car.advanceOil(15);
    if (car.oilGripFactor !== 1 || car.oilDistanceRemainingM !== 0)
      throw Error('Oil effect did not end after 30 meters');
    car.coatWithOil(0);
    if (Math.abs(car.oilGripFactorFor(0) - 0.28) > 0.001 || car.oilGripFactorFor(1) !== 1)
      throw Error('Oil affected wheels that never touched the puddle');
    car.tires[0].heat = 0.8;
    car.washWheel(0);
    if (car.oilGripFactor !== 1 || car.oilDistanceRemainingM !== 0 || car.tires[0].heat !== 0)
      throw Error('Water did not restore the oily or heated wheel');
    const moving = new Simulation();
    moving.car.coatWithOil();
    moving.body.velocity = { x: 6, y: 0 };
    moving.tick({ throttle: 0, steer: 0, action: false }, 1 / 120);
    if (!(moving.car.oilDistanceRemainingM < 30))
      throw Error('Simulation movement did not advance the oil distance');
    const mudCar = new Car();
    mudCar.coatWithMud();
    if (
      Math.abs(mudCar.statusEffects.factor('speed') - liquidConfig.mud.speedFactor) > 0.001 ||
      Math.abs(mudCar.statusEffects.factor('grip') - liquidConfig.mud.minimumGrip) > 0.001
    )
      throw Error('Mud did not apply its residual speed and grip modifiers');
    const dryDrive = new Simulation();
    const muddyDrive = new Simulation();
    dryDrive.body.velocity = { x: 12, y: 0 };
    muddyDrive.body.velocity = { x: 12, y: 0 };
    muddyDrive.car.coatWithMud();
    for (let tick = 0; tick < 60; tick++) {
      dryDrive.tick({ throttle: 1, steer: 0, action: false }, 1 / 120);
      muddyDrive.tick({ throttle: 1, steer: 0, action: false }, 1 / 120);
    }
    if (
      Math.hypot(muddyDrive.body.velocity.x, muddyDrive.body.velocity.y) >=
      Math.hypot(dryDrive.body.velocity.x, dryDrive.body.velocity.y) * 0.9
    )
      throw Error('Mud did not slow the vehicle');
    mudCar.statusEffects.advance(liquidConfig.mud.effectDistanceM / 2, 0);
    if (mudCar.statusEffects.factor('speed') <= liquidConfig.mud.speedFactor)
      throw Error('Mud slowdown did not recover with distance');
    mudCar.washWheel(0);
    if (
      mudCar.statusEffects.factor('grip', 0) !== 1 ||
      mudCar.statusEffects.factor('grip', 1) === 1
    )
      throw Error('Water should wash one muddy tire without washing the others');
    const mudVehicle = new VehicleEntity('mud-test', new Simulation());
    applyVehicleLiquidContacts(
      mudVehicle,
      [
        {
          materials: ['mud'],
          splashFieldId: 4,
          paint: { id: 'liquid:4', color: 'rgb(104 72 45)', opacity: 1, distanceM: 34 },
          paints: [{ id: 'liquid:4', color: 'rgb(104 72 45)', opacity: 1, distanceM: 34 }],
        },
      ],
      [{ x: 0, y: 0 }],
      0,
      40,
      true,
      true,
    );
    if (
      mudVehicle.sim.car.statusEffects.factor('speed', 0) >= liquidConfig.mud.speedFactor ||
      mudVehicle.sim.car.statusEffects.factor('grip', 0) >= liquidConfig.mud.minimumGrip
    )
      throw Error('Fresh mud contact did not apply both vehicle modifiers');
    applyVehicleLiquidContacts(mudVehicle, [null], [{ x: 0, y: 0 }], 0, 40, true, true);
    if (
      Math.abs(mudVehicle.sim.car.statusEffects.factor('speed', 0) - liquidConfig.mud.speedFactor) >
      0.001
    )
      throw Error('Leaving mud did not immediately remove the stronger puddle slowdown');
    const custom = new VehicleStatusEffects();
    custom.apply('temporary', {
      lifetime: { unit: 'seconds', amount: 2 },
      modifiers: { speed: 0.5 },
    });
    custom.advance(100, 1);
    if (Math.abs(custom.factor('speed') - 0.75) > 0.001)
      throw Error('A time-based generic status effect did not advance by seconds');
    const savedMud = new Simulation();
    savedMud.car.coatWithMud(1);
    const mudCheckpoint = savedMud.captureState();
    savedMud.car.statusEffects.clear();
    savedMud.restoreState(mudCheckpoint);
    if (
      Math.abs(savedMud.car.statusEffects.factor('speed', 1) - liquidConfig.mud.speedFactor) > 0.001
    )
      throw Error('Vehicle status effects did not survive a scene checkpoint');
    const saved = new Map();
    const storage = {
      getItem: (key) => saved.get(key) ?? null,
      setItem: (key, value) => saved.set(key, value),
    };
    const odometer = new Odometer(storage);
    odometer.add(10, 28);
    odometer.add(5, 20);
    odometer.flush();
    const restored = new Odometer(storage);
    if (
      restored.total.pixels !== 380 ||
      Math.abs(restored.kilometers - (380 * 0.0254) / 300 / 1000) > 1e-12 ||
      Math.abs(restored.miles - (380 * 0.0254) / 300 / 1609.344) > 1e-12 ||
      formatDistancePixels(20000) !== '20k' ||
      formatDistancePixels(20500) !== '20.5k' ||
      formatFullDistancePixels(20500) !== '20,500 px driven'
    )
      throw Error('Odometer did not persist pixels or convert them at 300 DPI');
    const screen = restored.cycleDpi();
    if (
      screen.dpiMode !== 'screen' ||
      screen.dpi !== 96 ||
      screen.pixels !== 380 ||
      Math.abs(screen.kilometers - (380 * 0.0254) / 96 / 1000) > 1e-12 ||
      Math.abs(screen.miles - (380 * 0.0254) / 96 / 1609.344) > 1e-12
    )
      throw Error('Screen DPI did not recalculate distance from unchanged pixels');
    const screenRestored = new Odometer(storage);
    if (screenRestored.dpiMode !== 'screen' || screenRestored.total.pixels !== 380)
      throw Error('Distance DPI preference did not persist');
    const print = screenRestored.cycleDpi();
    if (print.dpiMode !== 'print' || print.dpi !== 300 || print.pixels !== 380)
      throw Error('Distance DPI did not cycle back to print');
    screenRestored.reset();
    const cleared = new Odometer(storage);
    if (
      cleared.total.pixels !== 0 ||
      cleared.readout.kilometers !== 0 ||
      cleared.readout.miles !== 0
    )
      throw Error('Reset distance did not persist zero across sessions');
    console.log(
      'Liquid material, five-color mixing, puddle treads, mud slowdown, status effects, water wash, and distance checks passed.',
    );
  }
});
