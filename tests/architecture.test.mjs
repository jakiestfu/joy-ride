import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { workspaceDependencies } from './public-api-policy.mjs';
test('architecture regressions', async () => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const allowed = workspaceDependencies;
  const packages = new Map();
  for (const entry of await readdir(path.join(root, 'packages'), { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const directory = path.join(root, 'packages', entry.name);
    const manifest = JSON.parse(await readFile(path.join(directory, 'package.json'), 'utf8'));
    packages.set(manifest.name, { directory, manifest });
  }
  for (const name of Object.keys(allowed)) assert(packages.has(name), `Required package ${name}`);
  async function* sources(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) yield* sources(file);
      else if (/\.[cm]?[jt]sx?$/.test(entry.name)) yield file;
    }
  }
  function imports(source) {
    const specifiers = [];
    const visit = (node) => {
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier)
        specifiers.push(node.moduleSpecifier.text);
      if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument))
        specifiers.push(node.argument.literal.text);
      if (
        ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          node.expression.getText(source) === 'require') &&
        node.arguments[0] &&
        ts.isStringLiteralLike(node.arguments[0])
      )
        specifiers.push(node.arguments[0].text);
      ts.forEachChild(node, visit);
    };
    visit(source);
    return specifiers;
  }
  const graph = new Map();
  let files = 0;
  for (const [name, { directory, manifest }] of packages) {
    assert(name in allowed, `Classify the ownership of new package ${name}`);
    const dependencies = { ...manifest.dependencies, ...manifest.peerDependencies };
    const edges = Object.keys(dependencies).filter((dependency) =>
      dependency.startsWith('@joy-ride/'),
    );
    graph.set(name, edges);
    for (const dependency of edges)
      assert(allowed[name].includes(dependency), `${name} cannot depend on ${dependency}`);
    for (const key of Object.keys(manifest.exports ?? {})) {
      assert(
        !/vendor|\/src(?:\/|$)|\/internal(?:\/|$)|\*/.test(key),
        `Private source is not a public export: ${name}${key.slice(1)}`,
      );
    }
    for await (const file of sources(path.join(directory, 'src'))) {
      files++;
      const source = ts.createSourceFile(
        file,
        await readFile(file, 'utf8'),
        ts.ScriptTarget.Latest,
        true,
      );
      for (const specifier of imports(source)) {
        assert(
          !/^(?:vitest(?:\/|$)|@vitest\/)/.test(specifier),
          `${path.relative(root, file)} must not import the test runner into production`,
        );
        if (specifier.startsWith('culori'))
          assert.equal(specifier, 'culori/fn', 'Production color imports must remain modular');

        const workspace = [...packages.keys()].find(
          (candidate) => specifier === candidate || specifier.startsWith(candidate + '/'),
        );
        if (workspace) {
          assert(
            workspace === name || allowed[name].includes(workspace),
            `${path.relative(root, file)} imports forbidden package ${workspace}`,
          );
          assert(
            workspace === name || workspace in dependencies,
            `${name} must declare ${workspace}`,
          );
          const entry =
            specifier === workspace ? '.' : '.' + specifier.slice(workspace.length).split('?')[0];
          assert(
            entry in packages.get(workspace).manifest.exports,
            `${path.relative(root, file)} imports a private/unexported entry ${specifier}`,
          );
        }
        if (specifier.startsWith('.')) {
          const resolved = path.resolve(path.dirname(file), specifier);
          assert(
            resolved.startsWith(directory + path.sep),
            `Cross-package source import in ${path.relative(root, file)}: ${specifier}`,
          );
        }
        if (name === '@joy-ride/browser')
          assert(
            !/^(?:react(?:-dom)?(?:\/|$)|@base-ui\/|@phosphor-icons\/)/.test(specifier),
            `Browser runtime must not import presentation library ${specifier}`,
          );
      }
    }
  }
  const visited = new Set();
  function acyclic(name, ancestors = []) {
    assert(!ancestors.includes(name), `Package cycle: ${[...ancestors, name].join(' -> ')}`);
    if (visited.has(name)) return;
    for (const dependency of graph.get(name) ?? []) acyclic(dependency, [...ancestors, name]);
    visited.add(name);
  }
  for (const name of packages.keys()) acyclic(name);
  console.log(
    `Architecture passed: ${packages.size} acyclic packages, ${files} source files, declared boundaries, React-free browser runtime and private implementation exports.`,
  );
});
