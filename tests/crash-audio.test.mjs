import { beforeEach, test } from 'vitest';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { installAudioFetch } from './helpers/audio-fetch.mjs';
beforeEach(installAudioFetch);
test('crash audio regressions', async () => {
  {
    const { CrashAudio, crashClipFor, crashPlayback, crashClipUrls } =
      await import('../packages/engine/src/audio/crash-audio.ts');
    const sizes = Object.fromEntries(
      Object.entries(crashClipUrls).map(([kind, uri]) => {
        assert.match(
          new URL(uri, 'http://localhost').pathname,
          /^\/packages\/engine\/src\/assets\/audio\/default\/.+\.mp3$/,
        );
        const name = { low: 'soft', mid: 'medium', high: 'hard' }[kind];
        return [
          kind,
          statSync(`packages/engine/src/assets/audio/default/collision-${name}.mp3`).size,
        ];
      }),
    );
    assert.deepEqual(Object.keys(sizes), ['low', 'mid', 'high']);
    assert.ok(Object.values(sizes).every((size) => size > 2500));
    for (const kind of Object.keys(sizes)) {
      const result = spawnSync(
        'ffmpeg',
        [
          '-hide_banner',
          '-i',
          `packages/engine/src/assets/audio/default/collision-${{ low: 'soft', mid: 'medium', high: 'hard' }[kind]}.mp3`,
          '-af',
          'volumedetect',
          '-f',
          'null',
          '-',
        ],
        { encoding: 'utf8' },
      );
      if (result.error?.code === 'ENOENT') break;
      assert.equal(result.status, 0, `${kind} crash clip must decode`);
      const peak = Number(result.stderr.match(/max_volume: (-?[\d.]+) dB/)?.[1]);
      assert.ok(peak > -45, `${kind} crash clip is silent or too quiet (${peak} dB)`);
    }
    assert.equal(crashClipFor(2), 'low');
    assert.equal(crashClipFor(6), 'mid');
    assert.equal(crashClipFor(15), 'high');
    const soft = crashPlayback(2, 0.5);
    const medium = crashPlayback(6, 0.5);
    const hard = crashPlayback(15, 0.5);
    assert.ok(
      soft.volume < medium.volume && medium.volume < hard.volume <= 1,
      'crash volume should rise with impact speed',
    );
    assert.ok(
      soft.rate < medium.rate && medium.rate < hard.rate,
      'crash pitch should rise subtly with impact speed',
    );
    assert.ok(
      crashPlayback(6, 0).rate < medium.rate && medium.rate < crashPlayback(6, 1).rate,
      'equal-speed crashes should have slight pitch variation',
    );
    let decoded = 0;
    const played = [];
    const sources = [];
    const gain = () => ({
      gain: { value: 0 },
      disconnected: false,
      connect(next) {
        return next;
      },
      disconnect() {
        this.disconnected = true;
      },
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
            return next;
          },
          disconnect() {},
          start() {
            played.push(this.buffer.bytes);
          },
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
    for (let i = 0; decoded < 3 && i < 20; i++)
      await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(decoded, 3, 'all three audio files should decode');
    await Promise.resolve();
    audio.play(2);
    audio.play(6);
    assert.deepEqual(played, [sizes.low], 'solid hits need a short repeat guard');
    context.currentTime = 0.18;
    audio.play(6);
    context.currentTime = 0.36;
    audio.play(15);
    assert.deepEqual(played, [sizes.low, sizes.mid, sizes.high]);
    assert.ok(
      sources.every(
        (source) => source.playbackRate.value >= 0.9 && source.playbackRate.value <= 1.06,
      ),
      'playback pitch exceeded the intended range',
    );
    audio.silence();
    await Promise.resolve();
    assert.ok(sources.every((source) => source.stopped));
    audio.dispose();
    console.log(
      'Three file-backed crash clips, speed-based pitch and volume, cooldowns, and cleanup passed.',
    );
  }
});
