import { test, vi } from 'vitest';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
test('bookmarklet regressions', async () => {
  {
    const { bookmarkletUrl, fullEmbedCode, asyncEmbedCode, npmEmbedCode, reactEmbedCode } =
      await import('../packages/embed/src/startup/bookmarklet.ts');
    const { createPlaygroundConfiguration } =
      await import('../packages/game/src/playground/configuration.ts');
    const configuration = createPlaygroundConfiguration({
      definitions: {
        liquids: { ink: { base: 'paint', color: '#5271ff' } },
        vehicles: {
          artist: { base: 'electric-gt', slots: { 1: { action: 'eject', liquid: 'ink' } } },
        },
      },
      player: { vehicle: 'artist', appearance: 'dark' },
      game: {
        masterVolume: 0.42,
        idleSound: false,
        quality: 'medium',
        surfaceTone: 'dark',
        debug: true,
        autoPaint: true,
        vehicleDestructible: false,
      },
      dialog: { showLogo: true },
      bindings: [
        { target: '.headline[data-name="driver\'s"]', spec: { breakable: true, burnable: true } },
        { target: 'article > .card', spec: { solid: true } },
      ],
    });
    const url = bookmarkletUrl(configuration);
    const mountCalls = [];
    let stopped = 0;
    const embed = {
      active: undefined,
      mount(options) {
        mountCalls.push(options);
      },
    };
    const script = {};
    const sandbox = {
      window: { JoyRide: undefined },
      document: {
        createElement(tag) {
          if (tag !== 'script') throw new Error('Bookmarklet did not create a script');
          return script;
        },
        head: {
          append(node) {
            if (node !== script) throw new Error('Wrong script appended');
          },
        },
      },
    };
    const run = () => runInNewContext(url.slice('javascript:'.length), sandbox);
    run();
    if (
      script.src !== 'https://unpkg.com/@joy-ride/joy-ride@latest/embed.js' ||
      script.type !== 'module' ||
      !script.async ||
      script.charset !== 'utf-8'
    )
      throw new Error('Bookmarklet did not load the async embed bundle');
    sandbox.window.JoyRide = embed;
    script.onload();
    if (mountCalls[0].format || mountCalls[0].version)
      throw new Error('Generated embed includes unnecessary format metadata');
    const mounted = createPlaygroundConfiguration(mountCalls[0]);
    assert.deepEqual(
      { game: mounted.game, dialog: mounted.dialog },
      { game: configuration.game, dialog: configuration.dialog },
      'first mount keeps both option groups',
    );
    run();
    if (JSON.stringify(mountCalls[1]) !== JSON.stringify(mountCalls[0]))
      throw new Error('Loaded embed mount lost configured options');
    embed.active = {
      dispose() {
        stopped++;
      },
    };
    run();
    if (stopped !== 1 || mountCalls.length !== 2)
      throw new Error('Bookmarklet did not toggle the active drive off');
    const { format: _format, version: _version, ...setup } = configuration;
    const changed = bookmarkletUrl(
      createPlaygroundConfiguration({
        ...setup,
        game: { ...configuration.game, quality: 'high' },
      }),
    );
    if (changed === url) throw new Error('Changing an option did not update the bookmarklet URL');
    const full = fullEmbedCode(configuration);
    if (!full.includes('driver&#39;s'))
      throw new Error('Embed options must be preserved and HTML-escaped');
    assert.match(
      full,
      /<script\s+type="module"\s+src="https:\/\/unpkg\.com\/@joy-ride\/joy-ride@latest\/embed\.js"\s+data-jr-mount='/,
    );
    assert.doesNotMatch(full, /loadJoyRide|createElement\('script'\)|window\.JoyRide/);
    const generatedOptions = (code) =>
      runInNewContext(
        `(${code.match(/const ride = JoyRide\.mount\(([\s\S]*)\);\n\n\/\/ Call/)?.[1] ?? 'null'})`,
      );
    const htmlOptions = (code) =>
      JSON.parse(
        code
          .match(/data-jr-mount='([^']*)'/)?.[1]
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&#39;/g, "'")
          .replace(/&amp;/g, '&') ?? 'null',
      );
    assert.equal(JSON.stringify(htmlOptions(full)), JSON.stringify(mountCalls[0]));
    const asyncCdn = asyncEmbedCode(configuration);
    assert.match(asyncCdn, /await import\(/);
    assert.doesNotMatch(asyncCdn, /@vite-ignore|webpackIgnore|joyRideOptions/);
    assert.match(asyncCdn, /JoyRide\.mount\(\{\n {2}definitions:/);
    assert.match(asyncCdn, /\n {2}player: \{/);
    assert.doesNotMatch(asyncCdn, /window\.JoyRide|createElement\('script'\)/);
    assert.equal(JSON.stringify(generatedOptions(asyncCdn)), JSON.stringify(mountCalls[0]));
    const npmCode = npmEmbedCode(configuration);
    assert.match(npmCode, /import JoyRide from '@joy-ride\/joy-ride'/);
    assert.doesNotMatch(npmCode, /joyRideOptions|"player":/);
    assert.equal(JSON.stringify(generatedOptions(npmCode)), JSON.stringify(mountCalls[0]));
    const reactCode = reactEmbedCode(configuration);
    assert.match(reactCode, /import .*react.*;\nimport JoyRide.*;\n\nexport const/);
    assert.match(reactCode, /useEffect\(\(\) => \{/);
    assert.match(reactCode, /\);\n\n {4}return \(\) => ride\.dispose\(\);/);
    let effectCleanup;
    let reactMount;
    let reactDisposed = 0;
    const executable = reactCode.replace(/^import .+;$/gm, '').replace('export const', 'const');
    runInNewContext(`${executable}\nJoyRideExperience();`, {
      useEffect: (effect, dependencies) => {
        assert.equal(dependencies.length, 0);
        effectCleanup = effect();
      },
      JoyRide: {
        mount: (options) => {
          reactMount = options;
          return { dispose: () => reactDisposed++ };
        },
      },
    });
    assert.equal(JSON.stringify(reactMount), JSON.stringify(mountCalls[0]));
    effectCleanup();
    assert.equal(reactDisposed, 1, 'React cleanup disposes the mounted instance');
    assert.match(full, /^<script\n {2}type="module"\n {2}src=/);
    const assetConfiguration = createPlaygroundConfiguration({
      definitions: {
        vehicles: {
          stock: {
            base: 'porsche-911-997',
            image: { src: '/joy-ride/assets/porsche.webp', scale: 1.1 },
          },
          custom: { base: 'electric-gt', image: { src: './custom.webp' } },
          inline: { base: 'electric-gt', image: { src: 'data:image/png;base64,AAAA' } },
        },
      },
      player: { vehicle: 'stock' },
    });
    const unchanged = JSON.stringify(assetConfiguration);
    const oldDocument = globalThis.document;
    let assetBookmarklet, assetHtml;
    try {
      vi.stubGlobal('document', { baseURI: 'https://jakiestfu.github.io/joy-ride/' });
      assetBookmarklet = bookmarkletUrl(assetConfiguration);
      assetHtml = fullEmbedCode(assetConfiguration);
    } finally {
      if (oldDocument === undefined) delete globalThis.document;
      else vi.stubGlobal('document', oldDocument);
    }
    const foreignMounts = [];
    const foreignContext = {
      window: { JoyRide: { mount: (options) => foreignMounts.push(options) } },
      document: { baseURI: 'https://example.com/some/page' },
    };
    runInNewContext(assetBookmarklet.slice('javascript:'.length), foreignContext);
    assert.equal(foreignMounts.length, 1);
    for (const options of [foreignMounts[0], htmlOptions(assetHtml)]) {
      const vehicles = options.definitions.vehicles;
      assert.equal(
        vehicles.stock.image.src,
        'https://jakiestfu.github.io/joy-ride/assets/porsche.webp',
      );
      assert.equal(vehicles.stock.image.scale, 1.1);
      assert.equal(vehicles.custom.image.src, 'https://jakiestfu.github.io/joy-ride/custom.webp');
      assert.equal(vehicles.inline.image.src, 'data:image/png;base64,AAAA');
    }
    assert.equal(
      JSON.stringify(assetConfiguration),
      unchanged,
      'export never mutates authored configuration',
    );
    console.log('Bookmarklet loading, complete options, changes, and toggle checks passed.');
  }
});
