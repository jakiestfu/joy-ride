import { test } from 'vitest';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
test('code block regressions', async () => {
  const require = createRequire(new URL('../packages/ui/package.json', import.meta.url));
  const { createElement } = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  {
    const { CodeBlock } = await import('../packages/ui/src/components/documentation/CodeBlock.tsx');
    const render = (code, language, props = {}) =>
      renderToStaticMarkup(createElement(CodeBlock, { code, language, ...props }));
    const decode = (html) =>
      html
        .replaceAll('&lt;', '<')
        .replaceAll('&gt;', '>')
        .replaceAll('&quot;', '"')
        .replaceAll('&#x27;', "'")
        .replaceAll('&amp;', '&');
    const source = (html) =>
      decode(html.match(/<code[^>]*>([\s\S]*?)<\/code>/)[1].replace(/<[^>]*>/g, ''));
    for (const [language, code] of [
      [
        'javascript',
        '// Paint ↗\nconst color = [224, 49, 57];\n\nride.ejectLiquid("paint", color);\n',
      ],
      [
        'tsx',
        'type Props = { title: string };\nexport const Demo = () => <button title="hi">Go</button>;',
      ],
      [
        'html',
        '<!-- Embed -->\n<script>const x = "<tag>";</script>\n<button onclick="alert(1)">Drive & learn</button>',
      ],
      ['css', '.car { color: #e03027; /* accent */ }'],
      ['json', '{ "ready": true, "points": 50 }'],
      ['shell', 'npm install @example/toy'],
      ['text', 'Volume conserved.\n0.0000% drift\n'],
    ]) {
      const html = render(code, language);
      assert.equal(source(html), code, `${language}: whitespace, Unicode and source preserved`);
      assert.equal(html, render(code, language), `${language}: deterministic SSR without a DOM`);
      if (language !== 'text')
        assert.match(html, /sh__token--/, `${language}: syntax tokens rendered`);
      assert.ok(!html.includes('<script>'), 'HTML snippets never create executable markup');
      assert.ok(!html.includes(' onclick='), 'HTML attributes stay inside escaped source text');
    }
    assert.match(render('const ready = true;', 'javascript'), /sh__token--keyword/);
    assert.match(render('<button>Drive</button>', 'html'), /sh__token--entity/);
    assert.match(render('const x = 1;', 'javascript', { theme: 'dark' }), /--sh-keyword:#e7a1aa/);
    assert.match(render('x', 'text', { wrap: true }), /data-wrap/);
    const propertyLinks = { quality: '#jr-doc-option-preferences-quality' };
    const example = '// Choose quality.\nconst options = { quality: "high" };';
    const linked = render(example, 'javascript', { propertyLinks });
    assert.equal(source(linked), example, 'property links preserve the copied source');
    assert.match(linked, /href="#jr-doc-option-preferences-quality"[^>]*>quality<\/a>/);
    assert.equal((linked.match(/<a /g) ?? []).length, 1, 'only the property name is linked');
    assert.doesNotMatch(render('// quality: high', 'javascript', { propertyLinks }), /<a /);
    assert.doesNotMatch(
      render('const quality = "quality:";', 'javascript', { propertyLinks }),
      /<a /,
    );
    assert.doesNotMatch(render('x', 'text', { copyable: false }), /<button/);
    assert.match(
      render('x', 'text', { panelId: 'code-panel', labelledBy: 'js-tab' }),
      /role="tabpanel" aria-labelledby="js-tab"/,
    );
    console.log(
      'Code blocks: SSR, source fidelity, syntax tokens, escaping and tab accessibility pass.',
    );
  }
});
