# Game audio

All eight approved recordings live in `default/`:

| File             | Used for                                                                |
| ---------------- | ----------------------------------------------------------------------- |
| `boost.opus`     | One boost burst, capped at the recording duration.                      |
| `collision.opus` | All collision strengths; speed controls gain and subtle pitch.          |
| `crush.opus`     | Crush impacts.                                                          |
| `explosion.opus` | Combustible and rocket blasts; rocket launch is seven semitones higher. |
| `fire.opus`      | A prepared, seamless burning loop.                                      |
| `gunfire.opus`   | The approved MP38 shot, triggered per volley.                           |
| `ricochet.opus`  | One recorded rebound with random pitch variation.                       |
| `tires.opus`     | A prepared 0.4295-second loop; tire physics controls pitch and gain.    |

A boost plays once per press, for at most the prepared recording's duration.
Holding longer cannot repeat it; release and press again for another burst.
Shorter vehicle boost durations end it sooner.

Engine, horn, shutdown, flamethrower, rocket exhaust, and ghost mode use
synthesis.

All audio licensing, source credits, and attribution are maintained in
[THIRD_PARTY_NOTICES.md](../../../../../THIRD_PARTY_NOTICES.md).
`default/processing.json` stores technical edit records, hashes, and AI
generation provenance. There are no per-recording license files.

## Preparing audio

Compressed source masters live in `default/source/` and are excluded from the
browser bundle. `pnpm prepare:audio` prepares all eight runtime recordings. For
tires, it also extracts seconds 0.981–1.4505, removes DC, and applies a 40 ms
circular crossfade with level compensation.

Builds check preparation automatically. Prepared recordings are checked in, so
unchanged builds need no encoder. FFmpeg is needed only to regenerate assets.
Use `pnpm prepare:audio --force` to rebuild them, or
`pnpm prepare:audio --check` to verify they are current. The browser fetches and
decodes the finished files; it does not cut or crossfade audio.

Playback-time pitch, gain, and filters remain dynamic so files are shared across effects.

## Loudness and encoding

Preparation measures each recording's integrated loudness and matches it to
-20 LUFS. An oversampled limiter controls brief peaks; the encoded Opus file is then
measured again. Preparation fails if loudness differs by more than 1.5 LU or
true peak exceeds -1.5 dBTP. Results are recorded in `default/processing.json`.
Runtime files are mono, 48 kHz, 64 kbps Opus with variable bitrate. Source
masters use 80 kbps for mono and 96 kbps for stereo. Opus is lossy; original
file hashes and AI generation records are retained. `processing.json` records
source and runtime codec, container, channels, bitrate, hashes, and level results.

`audio-mix.ts` sets the relative game mix after normalization. Proximity,
collision strength, tire physics, and effect envelopes still adjust playback
volume dynamically. Synthesis uses those mix trims too.

## Audio sets

`audioSet: 'default'` uses `default/`. A custom set can override individual
same-named Opus files in another direct child folder. Missing files use `default/`.
Run `pnpm sync:audio` after adding or removing files. It also updates the small
boost-duration module used by physics, without importing audio URLs into the simulation. Nested masters are excluded
from the asset registry and bundles.

Builds emit recordings as separate assets, fetched and decoded asynchronously
after audio activation. No recording delays the procedural engine's startup.

To generate a new take, see [Generate sound effects](../../../README.md#generate-sound-effects).

## Browser support

Opus decoding is checked in Chromium, Firefox, and WebKit. Safari supports
Ogg Opus on macOS 15.4+, iOS 18.4+, iPadOS 18.4+, and visionOS 2.4+ with
[Safari 18.4 or newer](https://webkit.org/blog/16574/webkit-features-in-safari-18-4/).
