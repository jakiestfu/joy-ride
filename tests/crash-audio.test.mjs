import { beforeEach, test } from 'vitest';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { installAudioFetch } from './helpers/audio-fetch.mjs';

beforeEach(installAudioFetch);

test('one car-body sample covers collision strengths with restrained speed-based pitch', async () => {
  const { CrashAudio, crashPlayback } = await import('../packages/engine/src/audio/crash-audio.ts');
  const path = 'packages/engine/src/assets/audio/cleared/collision.opus';
  const size = statSync(path).size;
  assert.ok(size > 2500);
  const decodedFile = spawnSync(
    'ffmpeg',
    ['-hide_banner', '-i', path, '-af', 'volumedetect', '-f', 'null', '-'],
    { encoding: 'utf8' },
  );
  if (decodedFile.error?.code !== 'ENOENT') {
    assert.equal(decodedFile.status, 0, 'the selected collision must decode');
    const peak = Number(decodedFile.stderr.match(/max_volume: (-?[\d.]+) dB/)?.[1]);
    assert.ok(peak > -45, 'the collision must contain an audible signal');
  }
  const soft = crashPlayback(2);
  const medium = crashPlayback(6);
  const hard = crashPlayback(15);
  assert.ok(soft.volume < medium.volume && medium.volume < hard.volume && hard.volume <= 1);
  assert.ok(soft.rate < medium.rate && medium.rate < hard.rate);
  for (const speed of [-5, 0, 2, 6, 15, 18, 100]) {
    const playback = crashPlayback(speed);
    assert.ok(
      Math.abs(12 * Math.log2(playback.rate)) <= 0.5 + 1e-9,
      'collision pitch stays within half a semitone',
    );
    assert.deepEqual(crashPlayback(speed), playback, 'equal impact speeds produce equal pitch');
  }
  assert.deepEqual(crashPlayback(100), crashPlayback(18), 'extreme speeds clamp safely');
  let decoded = 0;
  const sources = [];
  const gain = () => ({
    gain: { value: 0 },
    connect(next) {
      return next;
    },
    disconnect() {},
  });
  const context = {
    currentTime: 0,
    destination: gain(),
    createGain: gain,
    async decodeAudioData(data) {
      decoded++;
      return { bytes: data.byteLength };
    },
    createBufferSource() {
      const source = {
        buffer: null,
        playbackRate: { value: 1 },
        stopped: false,
        connect(next) {
          this.gain = next;
          return next;
        },
        disconnect() {},
        start() {},
        stop() {
          this.stopped = true;
          queueMicrotask(() => this.onended?.());
        },
      };
      sources.push(source);
      return source;
    },
  };
  const audio = new CrashAudio(context);
  await audio.loadComplete;
  assert.equal(decoded, 1, 'only one recording is decoded');
  for (const speed of [NaN, Infinity, -1, 0.5]) audio.play(speed);
  assert.equal(sources.length, 0, 'invalid and negligible impacts stay silent');
  audio.play(2);
  audio.play(6);
  assert.equal(sources.length, 1, 'repeated contacts retain the short cooldown');
  context.currentTime = 0.18;
  audio.play(6);
  context.currentTime = 0.36;
  audio.play(15);
  assert.equal(sources.length, 3);
  for (let i = 0; i < sources.length; i++) {
    assert.equal(sources[i].buffer, sources[0].buffer, 'all strengths reuse the same buffer');
    assert.equal(sources[i].buffer.bytes, size);
    assert.equal(sources[i].playbackRate.value, [soft, medium, hard][i].rate);
    assert.equal(sources[i].gain.gain.value, [soft, medium, hard][i].volume);
  }
  audio.silence();
  await Promise.resolve();
  assert.ok(sources.every((source) => source.stopped));
  audio.dispose();
  context.currentTime = 1;
  audio.play(15);
  assert.equal(sources.length, 3, 'disposed audio cannot start another impact');
});
