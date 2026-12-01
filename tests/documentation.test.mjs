import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import ts from 'typescript';
test('documentation regressions', async () => {
  {
    const [
      { apiChapters, apiMarkdown, documentationChapters, searchDocumentation },
      { Documentation, DocumentationChapterContent },
      { attributeNames },
      { vehiclePresets },
      { resolveCoreOptions },
      { createPlaygroundConfiguration },
    ] = await Promise.all([
      import('../packages/ui/src/documentation/document.ts'),
      import('../packages/ui/src/components/documentation/Documentation.tsx'),
      import('../packages/engine/src/authoring/config/schema.ts'),
      import('../packages/engine/src/vehicle/presets.ts'),
      import('../packages/engine/src/options/runtime-options.ts'),
      import('../packages/engine/src/authoring/config/configuration.ts'),
    ]);
    const require = createRequire(new URL('../packages/ui/package.json', import.meta.url));
    const React = require('react');
    const { renderToStaticMarkup } = require('react-dom/server');
    const { unified } = require('unified');
    const { default: remarkParse } = require('remark-parse');
    const { default: remarkGfm } = require('remark-gfm');
    const tree = unified().use(remarkParse).use(remarkGfm).parse(apiMarkdown);
    for (const table of tree.children.filter((node) => node.type === 'table')) {
      for (const row of table.children) {
        assert.equal(
          row.children.length,
          table.children[0].children.length,
          `Reference table on line ${row.position.start.line} has consistent columns`,
        );
      }
    }
    const ids = apiChapters.flatMap((chapter) => chapter.headings.map((heading) => heading.id));
    assert.equal(new Set(ids).size, ids.length, 'every anchor is unique');
    assert.equal(searchDocumentation('unfindable-joyride-term').length, 0);
    assert.equal(searchDocumentation('   ').length, 0);
    assert(
      searchDocumentation('npm install').some((result) => result.title === 'npm, pnpm, or Yarn'),
      'search finds installation commands inside sections',
    );
    assert(
      searchDocumentation('burnable').some((result) => result.chapterTitle === 'Get started'),
      'search covers section content across chapters',
    );
    for (const chapter of apiChapters) {
      const markup = renderToStaticMarkup(
        React.createElement(DocumentationChapterContent, { chapter }),
      );
      for (const heading of chapter.headings)
        assert(markup.includes(`id="${heading.id}"`), `rendered anchor ${heading.id}`);
      assert(!markup.includes('<script'), 'Markdown does not render raw executable HTML');
      for (const link of chapter.markdown.matchAll(/\]\(#(jr-doc-option-[a-z0-9-]+)\)/g))
        assert(markup.includes(`id="${link[1]}"`), `property reference target ${link[1]}`);
    }
    for (const attribute of new Set(attributeNames))
      assert(apiMarkdown.includes(attribute), `document canonical attribute ${attribute}`);
    for (const preset of Object.values(vehiclePresets))
      assert(apiMarkdown.includes(`\`${preset.id}\``), `document shipped vehicle ID ${preset.id}`);
    const source = ts.createSourceFile(
      'contracts.ts',
      await readFile(new URL('../packages/embed/src/contracts.ts', import.meta.url), 'utf8'),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    const controller = source.statements.find(
      (node) => ts.isTypeAliasDeclaration(node) && node.name.text === 'RideController',
    );
    for (const member of controller.type.members)
      assert(
        apiMarkdown.includes(`ride.${member.name.getText(source)}`),
        `document controller member ${member.name.getText(source)}`,
      );
    const entry = ts.createSourceFile(
      'index.tsx',
      await readFile(new URL('../packages/embed/src/index.tsx', import.meta.url), 'utf8'),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    const api = entry.statements.find(
      (node) =>
        ts.isVariableStatement(node) &&
        node.declarationList.declarations.some((item) => item.name.getText(entry) === 'api'),
    ).declarationList.declarations[0].initializer;
    for (const member of api.properties) {
      const name = member.name?.getText(entry);
      if (name) assert(apiMarkdown.includes(`JoyRide.${name}`), `document global member ${name}`);
    }
    const reactEntry = ts.createSourceFile(
      'ui.ts',
      await readFile(new URL('../packages/ui/src/index.ts', import.meta.url), 'utf8'),
      ts.ScriptTarget.Latest,
      true,
    );
    for (const statement of reactEntry.statements) {
      if (
        !ts.isExportDeclaration(statement) ||
        statement.isTypeOnly ||
        !statement.exportClause ||
        !ts.isNamedExports(statement.exportClause)
      )
        continue;
      for (const member of statement.exportClause.elements) {
        if (!member.isTypeOnly)
          assert(
            apiMarkdown.includes(`\`${member.name.text}\``),
            `document React building block ${member.name.text}`,
          );
      }
    }
    assert(
      resolveCoreOptions().vehicleTabs.includes('documentation'),
      'documentation is available by default',
    );
    for (const tab of (await import('../packages/engine/src/options/catalog.ts')).dialogTabs)
      assert(apiMarkdown.includes(`\`${tab}\``), `document configurable dialog tab ${tab}`);
    assert.deepEqual(
      createPlaygroundConfiguration({ dialog: { vehicleTabs: ['documentation'] } }).dialog
        .vehicleTabs,
      ['documentation'],
      'documentation survives strict configuration export',
    );
    const single = renderToStaticMarkup(
      React.createElement(Documentation, {
        location: { chapter: apiChapters[0].id, anchor: apiChapters[0].id },
        onNavigate() {},
      }),
    );
    assert(single.includes('aria-label="API documentation"'));
    assert(single.includes('aria-current="page"'));
    assert(single.includes('joy-docs-navigation'));
    assert(single.includes('aria-label="Search documentation"'));
    assert(single.includes('Installation'));
    assert(single.includes('Get started'));
    assert(
      !single.includes(`<h2 id="${apiChapters[1].id}"`),
      'only the selected chapter renders, not the whole reference',
    );
    assert(single.includes('data-slot="code-block-copy-button"'), 'examples have a copy action');
    assert(single.includes('Copy TypeScript'), 'Markdown ts fences use TypeScript highlighting');
    const tricky = documentationChapters(
      '## **One**\n\n```md\n## A code example\n```\n\n### `Method()`\n\n## One\n',
    );
    assert.equal(tricky.length, 2, 'fenced code headings never become navigation');
    assert.equal(tricky[0].id, 'jr-doc-one');
    assert.equal(tricky[1].id, 'jr-doc-one-2', 'duplicate headings have stable unique anchors');
    assert.equal(
      tricky[0].headings[1].title,
      'Method()',
      'inline Markdown is plain text in navigation',
    );
    const unsafe = documentationChapters(
      '## Safety\n\n<script>alert(1)</script>\n\n[Bad](javascript:alert(1))\n',
    );
    const safe = renderToStaticMarkup(
      React.createElement(DocumentationChapterContent, { chapter: unsafe[0] }),
    );
    assert(!safe.includes('<script'));
    assert(!safe.includes('href="javascript:'));
    console.log(
      `Documentation passed: ${apiChapters.length} Markdown chapters, ${ids.length} unique anchors, complete controller/global/attribute coverage, chapter-only rendering, safe markup, copyable examples and tab configuration.`,
    );
  }
});
