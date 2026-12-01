import { rolldown } from 'rolldown';
import { dts } from 'rolldown-plugin-dts';
import { resolve } from 'node:path';

const build = await rolldown({
  input: {
    index: resolve('src/index.tsx'),
    react: resolve('src/react.tsx'),
    bookmarklet: resolve('src/startup/bookmarklet.ts'),
  },
  external: (id) =>
    !id.startsWith('.') && !id.startsWith('/') && !id.startsWith('@joy-ride/') && id !== 'xstate',
  plugins: [
    dts({
      dtsOnly: true,
      generator: 'tsc',
      tsc: { eager: true },
      compilerOptions: { noEmit: false },
      typecheck: true,
    }),
  ],
});

try {
  await build.write({
    dir: 'dist',
    format: 'es',
    entryFileNames: '[name].d.ts',
  });
} finally {
  await build.close();
}
