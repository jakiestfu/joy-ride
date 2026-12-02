# Game audio sets

The game loads MP3 effects from `audio/<set-name>/<file-name>.mp3`. The complete
`default/` folder contains all 19 file-backed effects. Engine and horn remain
live audio synthesis; every other game effect uses a file.
Builds emit MP3s as separate assets. The browser fetches and decodes them
asynchronously after audio starts, without delaying engine startup for the
full effect library. The synthetic engine fades in over 300 ms; no starter
recording is loaded or played.

Select a set in code when starting a game:

```ts
JoyRide.mount({ audioSet: 'default' });
// or: JoyRide.mount({ audioSet: 'cc0-preview' });
```

`new EngineAudio(preset, { audioSet: 'cc0-preview' })` and
`new CanvasWorld(canvas, level, { audioSet: 'cc0-preview' })` use the same
selection. The set is fixed for the life of the audio engine; start a new game
to switch it. `audioSet` is also saved in portable playground configurations.

To try a new set, create `audio/my-set/` and add same-named MP3 files for the
effects you want to replace. Missing files automatically use `audio/default/`.
The `cc0-preview/` folder demonstrates this with one alternative soft collision.
Its [source and license record](cc0-preview/README.md) lives with the recording. The sound lab at
`/audio/` can play default and selected files side by side.

The default folder preserves the previous production recordings and the MP3s
rendered from earlier generated effects. These files are the audio source of
truth; the retired synthesis models and render scripts are no longer maintained.

`default/tire-screech.mp3` also has a documented CC0 source. It is an MP3 of
[Screeching Tires #1](https://bigsoundbank.com/screeching-tires-1-s2368.html)
(BigSoundBank sound 2368) by Dorian Clair, released under
[CC0](https://creativecommons.org/publicdomain/zero/1.0/). The original WAV is
48 kHz, mono, 24-bit. Playback loops 0.981–1.4505 seconds of it with a 40 ms
circular crossfade, DC removal, and correlation-based level compensation.

Generate new takes with `pnpm run generate:sfx "prompt" path/to/effect.mp3`.
See [Generate sound effects](../../../README.md#generate-sound-effects) for API
setup, audio-set registration, provenance, and the distinction between generated
assets and explicitly CC0 sources.
