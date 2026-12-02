import { afterEach, beforeEach, test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { main } from '../scripts/generate-sfx.ts';

vi.mock('node:timers/promises', () => ({ setTimeout: vi.fn(async () => {}) }));

const id = 'a'.repeat(64);
const key = 'test-stability-key';
const wav = Buffer.from('RIFF\x10\0\0\0WAVEfmt \0\0\0\0');
const mp3 = Buffer.from('ID3\x04\0\0test-audio');
let directory;
let fetchMock;
const job = () => Response.json({ id }, { status: 202 });
const audio = (bytes = wav) =>
  new Response(bytes, {
    headers: { 'Content-Type': 'audio/wav', seed: '123', 'finish-reason': 'SUCCESS' },
  });

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'joyride-sfx-'));
  vi.stubEnv('STABILITY_API_KEY', key);
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.mocked(delay).mockClear();
});
afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

test('accepts a quoted prompt and spaced output path, polls once, and records provenance', async () => {
  fetchMock
    .mockResolvedValueOnce(job())
    .mockResolvedValueOnce(Response.json({ status: 'in-progress' }, { status: 202 }))
    .mockResolvedValueOnce(audio());
  const prompt = 'One metallic "ping"; no music, no $shell substitutions.';
  const output = join(directory, 'new set', 'ricochet 01.wav');
  await main([prompt, output, '--duration', '2.5', '--seed', '42']);
  const [url, request] = fetchMock.mock.calls[0];
  assert.equal(url, 'https://api.stability.ai/v2beta/audio/stable-audio/text-to-audio');
  assert.equal(request.method, 'POST');
  assert.equal(request.headers.Authorization, `Bearer ${key}`);
  assert.deepEqual(Object.fromEntries(request.body), {
    prompt,
    model: 'stable-audio-3',
    duration: '2.5',
    seed: '42',
    output_format: 'wav',
  });
  assert.equal(fetchMock.mock.calls[1][0], `https://api.stability.ai/v2beta/audio/results/${id}`);
  assert.equal(fetchMock.mock.calls.filter(([, options]) => options.method === 'POST').length, 1);
  assert.equal(vi.mocked(delay).mock.calls[0][0], 10_000);
  assert.deepEqual(await readFile(output), wav);
  const provenance = JSON.parse(await readFile(`${output}.json`, 'utf8'));
  assert.equal(provenance.prompt, prompt);
  assert.equal(provenance.seed, 123, 'record the returned seed, not just the requested seed');
  assert.equal(provenance.requestedSeed, 42);
  assert.equal(provenance.generationId, id);
  assert.match(provenance.sha256, /^[0-9a-f]{64}$/);
  assert.equal(provenance.license, undefined, 'generation must not automatically claim CC0');
  assert.ok(!JSON.stringify(provenance).includes(key));
});

test('infers MP3 from the path and defaults to a short three-second effect', async () => {
  fetchMock.mockResolvedValueOnce(job()).mockResolvedValueOnce(audio(mp3));
  const output = join(directory, 'impact.mp3');
  await main(['A dry metal impact', output]);
  assert.equal(fetchMock.mock.calls[0][1].body.get('output_format'), 'mp3');
  assert.equal(fetchMock.mock.calls[0][1].body.get('duration'), '3');
  assert.deepEqual(await readFile(output), mp3);
});

test('validates inputs and credentials before submitting a paid request', async () => {
  const output = join(directory, 'clip.wav');
  for (const args of [
    [],
    [''],
    [' ', output],
    ['x'.repeat(10001), output],
    ['Sound', 'clip.ogg'],
    ['Sound', output, '--duration', '0'],
    ['Sound', output, '--duration', '381'],
    ['Sound', output, '--duration', 'NaN'],
    ['Sound', output, '--seed', '-1'],
    ['Sound', output, '--seed', '1.5'],
    ['Sound', output, '--seed', '4294967295'],
    ['Sound', output, '--unknown'],
  ]) {
    await assert.rejects(main(args));
  }
  vi.stubEnv('STABILITY_API_KEY', '');
  await assert.rejects(main(['Sound', output]), /STABILITY_API_KEY/);
  assert.equal(fetchMock.mock.calls.length, 0);
});

test('refuses existing audio or provenance before spending credits; --force explicitly replaces them', async () => {
  const output = join(directory, 'clip.wav');
  await writeFile(`${output}.json`, 'existing provenance');
  await assert.rejects(main(['Sound', output]), /already exists/);
  assert.equal(fetchMock.mock.calls.length, 0);
  await writeFile(output, 'existing audio');
  fetchMock.mockResolvedValueOnce(job()).mockResolvedValueOnce(audio());
  await main(['Sound', output, '--force']);
  assert.deepEqual(await readFile(output), wav);
  await assert.rejects(main(['Sound', output]), /already exists/);
  assert.equal(fetchMock.mock.calls.length, 2);
});

test('reports API errors without exposing keys or re-submitting the generation', async () => {
  const output = join(directory, 'clip.wav');
  fetchMock.mockResolvedValueOnce(
    Response.json({ errors: [`Unauthorized: ${key}`] }, { status: 401 }),
  );
  await assert.rejects(
    main(['Sound', output]),
    (error) => /HTTP 401/.test(error.message) && !error.message.includes(key),
  );
  assert.equal(fetchMock.mock.calls.length, 1);
  await assert.rejects(readFile(output), { code: 'ENOENT' });
});

test('rate-limited polling waits without submitting a second paid job', async () => {
  fetchMock
    .mockResolvedValueOnce(job())
    .mockResolvedValueOnce(new Response(null, { status: 429 }))
    .mockResolvedValueOnce(audio());
  await main(['Sound', join(directory, 'clip.wav')]);
  assert.equal(vi.mocked(delay).mock.calls[0][0], 60_000);
  assert.equal(fetchMock.mock.calls.filter(([, request]) => request.method === 'POST').length, 1);
});

test('rejects malformed jobs, filtered outputs, and error bodies masquerading as audio', async () => {
  const output = join(directory, 'clip.wav');
  fetchMock.mockResolvedValueOnce(Response.json({ id: '../invalid' }, { status: 202 }));
  await assert.rejects(main(['Sound', output]), /generation ID/);
  fetchMock
    .mockResolvedValueOnce(job())
    .mockResolvedValueOnce(new Response(wav, { headers: { 'finish-reason': 'CONTENT_FILTERED' } }));
  await assert.rejects(main(['Sound', output]), /CONTENT_FILTERED/);
  fetchMock
    .mockResolvedValueOnce(job())
    .mockResolvedValueOnce(Response.json({ error: 'not audio' }));
  await assert.rejects(main(['Sound', output]), /invalid WAV/);
  fetchMock.mockResolvedValueOnce(job()).mockResolvedValueOnce(audio(wav));
  await assert.rejects(main(['Sound', join(directory, 'clip.mp3')]), /invalid MP3/);
  await assert.rejects(readFile(output), { code: 'ENOENT' });
  await assert.rejects(readFile(`${output}.json`), { code: 'ENOENT' });
});

test('help needs no credentials and never makes a network request', async () => {
  vi.stubEnv('STABILITY_API_KEY', '');
  await main(['--help']);
  assert.equal(fetchMock.mock.calls.length, 0);
  assert.match(vi.mocked(console.log).mock.calls[0][0], /Usage:/);
});
