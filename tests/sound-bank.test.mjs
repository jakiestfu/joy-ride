import { beforeEach, test } from 'vitest';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { installAudioFetch } from './helpers/audio-fetch.mjs';
import {
  audioSetNames,
  soundIds,
  soundCatalog,
  resolveSoundUrl,
  soundBank,
  disposeSoundBank,
} from '../packages/engine/src/audio/sound-bank.ts';

beforeEach(installAudioFetch);

function context() {
  return {
    decoded: 0,
    async decodeAudioData(bytes) {
      this.decoded++;
      return { bytes: bytes.byteLength };
    },
  };
}

test('every named effect resolves to a selected recording', () => {
  assert.equal(soundIds.length, 8);
  assert.equal(new Set(soundIds).size, soundIds.length);
  for (const id of soundIds) {
    assert.equal(
      existsSync(
        new URL(`../packages/engine/src/assets/audio/cleared/${id}.opus`, import.meta.url),
      ),
      true,
      id,
    );
    assert.equal(soundCatalog[id].kind, 'recording');
    assert.equal(resolveSoundUrl(id), soundCatalog[id].url);
    assert.match(new URL(resolveSoundUrl(id), 'http://localhost').pathname, /\.opus$/);
    assert.equal(resolveSoundUrl(id).startsWith('data:'), false);
  }
});

test('every cleared asset matches its measured loudness record and approved master', () => {
  const root = new URL('../packages/engine/src/assets/audio/cleared/', import.meta.url);
  const records = JSON.parse(readFileSync(new URL('processing.json', root), 'utf8'));
  assert.deepEqual(Object.keys(records).sort(), [...soundIds].sort());
  for (const id of soundIds) {
    const record = records[id];
    const digest = (path) =>
      createHash('sha256')
        .update(readFileSync(new URL(path, root)))
        .digest('hex');
    assert.equal(
      digest(`${id}.opus`),
      record.output.sha256,
      'measurements belong to the shipped asset',
    );
    assert.equal(
      digest(`source/${id}.opus`),
      record.source.sha256,
      'preparation retains the approved master',
    );
    assert.ok(Math.abs(record.loudness.after.lufs + 20) <= 1.5, `${id} loudness`);
    assert.ok(record.loudness.after.truePeakDb <= -1.5, `${id} peak headroom`);
  }
});

test('cleared is the complete baseline and unknown sets fall back to it', () => {
  assert.deepEqual(audioSetNames, ['default', 'cleared']);
  for (const id of soundIds) {
    assert.equal(resolveSoundUrl(id, 'cleared'), resolveSoundUrl(id));
    assert.equal(resolveSoundUrl(id, 'custom-set'), resolveSoundUrl(id));
    assert.match(resolveSoundUrl(id), /\/cleared\//);
  }
  assert.throws(() => resolveSoundUrl('crush', '../other'), /Invalid audio set/);
});

test('one bank per context and set decodes each sound only once', async () => {
  const audio = context();
  const bank = soundBank(audio, 'cleared');
  assert.equal(soundBank(audio), bank);
  const first = bank.load('gunfire');
  assert.equal(bank.load('gunfire'), first);
  const results = await bank.initialize();
  assert.ok(results.every((result) => result.status === 'fulfilled'));
  assert.equal(audio.decoded, soundIds.length);
  assert.throws(() => soundBank(audio, 'default'), /already uses set/);
  disposeSoundBank(audio);
  await assert.rejects(bank.load('gunfire'), /disposed/);
  assert.notEqual(soundBank(audio), bank);
  disposeSoundBank(audio);
});

test('failed decode can retry; disposing prevents a late buffer from reviving bank', async () => {
  const audio = context();
  const decode = audio.decodeAudioData.bind(audio);
  let fail = true;
  audio.decodeAudioData = async (bytes) => {
    if (fail) {
      fail = false;
      throw new Error('decode failed');
    }
    return decode(bytes);
  };
  const bank = soundBank(audio);
  await assert.rejects(bank.load('crush'), /decode failed/);
  assert.equal((await bank.load('crush')).bytes > 0, true);
  disposeSoundBank(audio);

  const delayed = context();
  let finish;
  delayed.decodeAudioData = () =>
    new Promise((resolve) => {
      finish = resolve;
    });
  const pending = soundBank(delayed).load('crush');
  for (let attempt = 0; !finish && attempt < 50; attempt++)
    await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(typeof finish, 'function');
  const rejection = assert.rejects(pending, /abort/i);
  disposeSoundBank(delayed);
  finish({});
  await rejection;
});
