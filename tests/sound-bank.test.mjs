import { beforeEach, test } from 'vitest';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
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

test('default contains every named audio file, including exported former synths', () => {
  assert.equal(soundIds.length, 19);
  assert.equal(new Set(soundIds).size, soundIds.length);
  for (const id of soundIds) {
    assert.equal(
      existsSync(new URL(`../packages/engine/src/assets/audio/default/${id}.mp3`, import.meta.url)),
      true,
      id,
    );
    assert.equal(soundCatalog[id].kind, 'recording');
    assert.equal(resolveSoundUrl(id), soundCatalog[id].url);
    assert.match(new URL(resolveSoundUrl(id), 'http://localhost').pathname, /\.mp3$/);
    assert.equal(resolveSoundUrl(id).startsWith('data:'), false);
  }
});

test('sparse set resolves its own files and falls back per missing effect', () => {
  assert.ok(audioSetNames.includes('cc0-preview'));
  assert.notEqual(
    resolveSoundUrl('collision-soft', 'cc0-preview'),
    resolveSoundUrl('collision-soft'),
  );
  assert.equal(resolveSoundUrl('machine-gun', 'cc0-preview'), resolveSoundUrl('machine-gun'));
  assert.equal(resolveSoundUrl('boost', 'cc0-preview'), resolveSoundUrl('boost'));
  assert.equal(resolveSoundUrl('rocket-launch', 'empty-set'), resolveSoundUrl('rocket-launch'));
  assert.throws(() => resolveSoundUrl('crush', '../other'), /Invalid audio set/);
});

test('one bank per context and set decodes each sound only once', async () => {
  const audio = context();
  const bank = soundBank(audio, 'cc0-preview');
  assert.equal(soundBank(audio), bank);
  const first = bank.load('machine-gun');
  assert.equal(bank.load('machine-gun'), first);
  const results = await bank.initialize();
  assert.ok(results.every((result) => result.status === 'fulfilled'));
  assert.equal(audio.decoded, soundIds.length);
  assert.throws(() => soundBank(audio, 'default'), /already uses set/);
  disposeSoundBank(audio);
  await assert.rejects(bank.load('machine-gun'), /disposed/);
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
