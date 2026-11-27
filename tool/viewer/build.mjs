#!/usr/bin/env node
// Bundle viewer.src.js with three into viewer.js: one classic script with no imports, because a holospace inlines
// each of a page's files into one document. Run after changing viewer.src.js or the three version.
//
//   node tool/viewer/build.mjs
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const here = (name) => fileURLToPath(new URL(name, import.meta.url));
await build({
  entryPoints: [here('viewer.src.js')],
  outfile: here('viewer.js'),
  bundle: true,
  format: 'esm',
  minify: true,
  legalComments: 'none',
  banner: { js: '// UOThree viewer: tool/viewer/viewer.src.js bundled with three.js r187 (MIT, Copyright 2010-2026 three.js authors).' },
});
console.log('wrote tool/viewer/viewer.js');
