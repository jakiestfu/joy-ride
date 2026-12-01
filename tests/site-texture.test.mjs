import { test } from 'vitest';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

test('site backgrounds preserve native element behavior', async () => {
  const require = createRequire(new URL('../apps/site/package.json', import.meta.url));
  const { createElement } = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const { SiteTexture } = await import('../packages/ui/src/components/ui/site-texture.tsx');
  const markup = renderToStaticMarkup(
    createElement(SiteTexture, {
      as: 'button',
      type: 'submit',
      disabled: true,
      texture: 'asphalt',
      tone: 'dark',
      children: 'Native control',
      className: 'custom',
    }),
  );
  assert.match(markup, /^<button/);
  assert.match(markup, /type="submit"/);
  assert.match(markup, /disabled=""/);
  assert.match(markup, /Native control/);
  assert.match(markup, /data-site-texture="asphalt"/);
  assert.doesNotMatch(markup, /<canvas|<img|data-jr-texture/);
});
