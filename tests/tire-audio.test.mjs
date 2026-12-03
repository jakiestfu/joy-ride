import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
test('tire audio regressions', async () => {
  const originalFetch = globalThis.fetch;
  function buffer(channels, length, sampleRate) {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return {
      length,
      sampleRate,
      numberOfChannels: channels,
      duration: length / sampleRate,
      getChannelData: (channel) => data[channel],
    };
  }
  function recording(sampleRate = 48000) {
    const clip = buffer(1, Math.ceil(2.1523125 * sampleRate), sampleRate);
    const data = clip.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      const t = i / sampleRate;
      // A steady, tonal screech surrounded by a deliberately dissimilar onset/tail.
      data[i] =
        t < 0.9 || t > 1.5
          ? 0.8
          : 0.2 * Math.sin(t * 950 * Math.PI * 2) + 0.08 * Math.sin(t * 1837 * Math.PI * 2) + 0.01;
    }
    return clip;
  }
  function preparedRecording(sampleRate = 48000) {
    const clip = buffer(1, Math.round(0.4295 * sampleRate), sampleRate);
    const data = clip.getChannelData(0);
    for (let i = 0; i < data.length; i++)
      data[i] = 0.2 * Math.sin((i / sampleRate) * 950 * Math.PI * 2);
    return clip;
  }
  function mockContext() {
    const sources = [],
      nodes = [];
    const param = () => ({
      value: 0,
      targets: [],
      setTargetAtTime(value, at, response) {
        this.value = value;
        this.targets.push({ value, at, response });
      },
    });
    const node = () => {
      const result = {
        gain: param(),
        frequency: param(),
        Q: param(),
        disconnected: false,
        connect(next) {
          return next;
        },
        disconnect() {
          this.disconnected = true;
        },
      };
      nodes.push(result);
      return result;
    };
    const context = {
      decoded: 0,
      currentTime: 0,
      sampleRate: 48000,
      destination: node(),
      createGain: node,
      createBiquadFilter: node,
      createBuffer() {
        throw new Error('Runtime tire playback must use the prepared buffer directly.');
      },
      createBufferSource() {
        const source = Object.assign(node(), {
          playbackRate: param(),
          stopAt: Infinity,
          start(at, offset) {
            this.startedAt = at;
            this.offset = offset;
          },
          stop(at) {
            this.stopAt = at;
          },
          onended: null,
        });
        sources.push(source);
        return source;
      },
      async decodeAudioData() {
        this.decoded++;
        return preparedRecording();
      },
    };
    const advance = (seconds) => {
      context.currentTime += seconds;
      for (const source of sources) {
        if (source.stopAt <= context.currentTime && !source.disconnected) source.onended?.();
      }
    };
    return { context, sources, nodes, advance };
  }
  try {
    const [
      { TireAudio, sampleTireAudioContacts },
      { Simulation },
      { createTireLoop, tireLoopRegion },
    ] = await Promise.all([
      import('../packages/engine/src/audio/tire-audio.ts'),
      import('../packages/engine/src/vehicle/simulation.ts'),
      import('../scripts/prepare-audio.ts'),
    ]);
    // Check the circular construction at both common browser sample rates.
    for (const sampleRate of [44100, 48000]) {
      const original = recording(sampleRate);
      const samples = createTireLoop(original.getChannelData(0), sampleRate);
      const loop = buffer(1, samples.length, sampleRate);
      loop.getChannelData(0).set(samples);
      assert.ok(Math.abs(loop.duration - 0.4295) < 1 / sampleRate);
      const data = loop.getChannelData(0);
      assert.ok(
        data.every((sample) => Number.isFinite(sample) && Math.abs(sample) < 0.4),
        'the loop excludes the original attack/tail and contains finite, unclipped audio',
      );
      const boundary =
        Math.round(tireLoopRegion.start * sampleRate) +
        Math.round(tireLoopRegion.crossfade * sampleRate);
      const input = original.getChannelData(0);
      assert.ok(
        Math.abs(data[0] - data.at(-1) - (input[boundary] - input[boundary - 1])) < 1e-6,
        'loop wrap must be consecutive input samples, not an arbitrary waveform discontinuity',
      );
      const mean = data.reduce((sum, value) => sum + value, 0) / data.length;
      assert.ok(Math.abs(mean) < 0.001, 'the cut removes DC offset');
    }
    const audioRoot = new URL('../packages/engine/src/assets/audio/default/', import.meta.url);
    assert.ok(
      statSync(new URL('tires.opus', audioRoot)).size <
        statSync(new URL('source/tires.opus', audioRoot)).size / 2,
      'the downloaded tire loop is less than half the source size',
    );
    const sim = new Simulation();
    sim.body.mass = 1200;
    sim.body.velocity = { x: 12, y: 3 };
    sim.body.spin = 0.8;
    sim.car.frontLoadFraction = 0.6;
    let contacts = sampleTireAudioContacts(sim, false);
    assert.ok(
      Math.abs(contacts.reduce((sum, contact) => sum + contact.loadN, 0) - 1200 * 9.81) < 1e-6,
    );
    const front = sim.car.tires.findIndex((tire) => tire.front);
    const rear = sim.car.tires.findIndex((tire) => !tire.front);
    assert.ok(
      contacts[front].loadN > contacts[rear].loadN,
      'axle weight transfer reaches the audio',
    );
    assert.notEqual(contacts[0].speedMps, contacts[1].speedMps, 'yaw changes each contact speed');
    const rolling = contacts[rear].wheelSpeedMps;
    contacts = sampleTireAudioContacts(sim, true);
    assert.equal(
      contacts[rear].wheelSpeedMps,
      rolling * 0.35,
      'rear handbrake models locked-wheel slip',
    );
    sim.body.velocity = { x: 0, y: 0 };
    sim.body.spin = 0;
    sim.car.tires[rear].spinning = true;
    sim.car.tires[rear].slipSpeedMps = 5;
    sim.car.tires[rear].skidding = true;
    sim.car.coatWithOil(rear);
    contacts = sampleTireAudioContacts(sim, true);
    assert.equal(contacts[rear].speedMps, 0);
    assert.equal(contacts[rear].wheelSpeedMps, 5, 'stationary burnout retains wheel speed');
    assert.ok(contacts[rear].grip < 1, 'slippery residue reduces friction sound');
    let fetched = 0;
    vi.stubGlobal('fetch', async () => {
      fetched++;
      return { ok: true, arrayBuffer: async () => new ArrayBuffer(8) };
    });
    const measurePitch = async (config, contact) => {
      const mock = mockContext();
      const audio = new TireAudio(mock.context, mock.context.destination, config);
      await audio.ready;
      audio.update(1 / 60, [contact], 1200);
      const rate = mock.sources[0].playbackRate.value;
      audio.dispose();
      mock.advance(0.1);
      return rate;
    };
    const lowSlip = {
      skidding: true,
      slipMps: 1.3,
      speedMps: 3,
      wheelSpeedMps: 1,
      loadN: 2943,
      heat: 1,
      grip: 1,
    };
    const highSlip = { ...lowSlip, slipMps: 12, speedMps: 30, wheelSpeedMps: 40, heat: 0.8 };
    const originalPitch = { pitchShiftSemitones: 0, pitchDynamics: 1 };
    const lowBefore = await measurePitch(originalPitch, lowSlip);
    const highBefore = await measurePitch(originalPitch, highSlip);
    const lowAfter = await measurePitch({}, lowSlip);
    const highAfter = await measurePitch({}, highSlip);
    assert.ok(
      lowAfter < lowBefore * 0.85,
      'default tuning noticeably deepens the low-slip screech',
    );
    assert.ok(
      highAfter / lowAfter > highBefore / lowBefore,
      'pitch dynamics expand the physical range instead of only transposing it',
    );
    const deeper = await measurePitch({ pitchShiftSemitones: -6 }, lowSlip);
    assert.ok(
      Math.abs(deeper / lowAfter - 2 ** (-3 / 12)) < 1e-10,
      'a further three-semitone transpose has the expected musical pitch ratio',
    );
    fetched = 0;
    const { context, sources, nodes, advance } = mockContext();
    const audio = new TireAudio(context);
    await audio.ready;
    assert.equal(fetched, 1, 'the tire sample loads asynchronously from its file');
    assert.equal(context.decoded, 1, 'the recording decodes once');
    audio.update(1 / 60, [], 1200);
    const contact = {
      skidding: false,
      slipMps: 0,
      speedMps: 30,
      wheelSpeedMps: 30,
      loadN: 2943,
      heat: 0.8,
      grip: 1,
    };
    audio.update(1 / 60, [contact], 1200);
    assert.equal(sources.length, 0, 'fast rolling without slip stays silent');
    const skid = { ...contact, skidding: true, slipMps: 5, speedMps: 12, wheelSpeedMps: 12 };
    const four = Array.from({ length: 4 }, () => ({ ...skid }));
    for (let frame = 0; frame < 3600; frame++) {
      audio.update(1 / 60, four, 1200);
      advance(1 / 60);
    }
    assert.equal(sources.length, 4, 'a minute-long drift keeps four voices without retriggering');
    assert.ok(sources.every((source) => source.loop && source.buffer.duration < 0.5));
    assert.equal(
      new Set(sources.map((source) => source.offset)).size,
      4,
      'contacts have independent phases',
    );
    const beforeRate = sources[0].playbackRate.value;
    const filters = nodes.filter((node) => node.type === 'lowpass');
    const beforeFrequency = filters[0].frequency.value;
    const gains = nodes.filter((node) => node.gain.targets.length);
    const beforeLevel = gains[0].gain.value;
    audio.update(
      1 / 60,
      four.map((value) => ({ ...value, wheelSpeedMps: 40, speedMps: 30, slipMps: 12 })),
      1200,
    );
    assert.ok(
      sources[0].playbackRate.value > beforeRate,
      'wheel spin and slip raise pitch continuously',
    );
    assert.ok(filters[0].frequency.value > beforeFrequency, 'speed/slip brighten the sound');
    assert.ok(gains[0].gain.value > beforeLevel, 'greater friction work increases loudness');
    const normalLevel = gains[0].gain.value;
    audio.update(
      1 / 60,
      four.map((value) => ({ ...value, grip: 0.05 })),
      1200,
    );
    assert.ok(gains[0].gain.value < normalLevel * 0.4, 'low friction is quieter than dry asphalt');
    const attack = gains[0].gain.targets[0].response;
    audio.update(1 / 60, [], 1200);
    assert.ok(gains[0].gain.targets.at(-1).response > attack, 'grip recovery has a slower release');
    assert.ok(
      sources.every((source) => source.stopAt === Infinity),
      'release never cuts a live screech immediately',
    );
    for (let frame = 0; frame < 120; frame++) {
      advance(1 / 60);
      audio.update(1 / 60, [], 1200);
    }
    advance(0.1);
    assert.ok(
      sources.every((source) => source.disconnected),
      'silent tails release all sources',
    );
    audio.update(1 / 60, [{ ...skid, speedMps: 0, wheelSpeedMps: 5 }], 1200);
    assert.equal(sources.length, 5, 'stationary spinning tires remain audible');
    audio.silence();
    audio.update(1 / 60, [skid], 1200);
    assert.equal(sources.length, 6, 'a new drift can start while a muted voice finishes');
    advance(0.1);
    assert.ok(!sources.at(-1).disconnected, 'an old voice ending cannot remove the new voice');
    audio.dispose();
    audio.dispose();
    advance(0.1);
    assert.ok(
      nodes.slice(1).every((node) => node.disconnected),
      'dispose releases the complete audio graph',
    );
    audio.update(1 / 60, four, 1200);
    assert.equal(sources.length, 6, 'disposed audio cannot restart');
    const late = mockContext();
    let decode;
    late.context.decodeAudioData = () =>
      new Promise((resolve) => {
        decode = resolve;
      });
    const cancelled = new TireAudio(late.context);
    await new Promise((resolve) => setImmediate(resolve));
    cancelled.dispose();
    decode(preparedRecording());
    await cancelled.ready;
    assert.equal(cancelled.clip, null, 'a late decode cannot revive disposed audio');
    console.log(
      'Tire loop continuity, per-wheel physics, sustained drift, envelopes, and cleanup passed.',
    );
  } finally {
    vi.stubGlobal('fetch', originalFetch);
  }
});
