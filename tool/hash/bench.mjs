#!/usr/bin/env node
// Serve a page that times BLAKE3 in this browser, under holospace's own frame policy.
//
//   node tool/hash/bench.mjs [port]      then open http://127.0.0.1:<port>/
//
// The policy is read from the holospace shell prism-code keeps on this machine (view.mjs, VIEW_POLICY), so the page
// may do exactly what a holospace View may: run WebAssembly ('wasm-unsafe-eval') and workers from blob:.
import { build } from 'esbuild';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { holospacePolicy } from '../holospace-policy.mjs';

const port = Number(process.argv[2] ?? 4570);
const { policy, release } = holospacePolicy();
const { outputFiles } = await build({ entryPoints: [fileURLToPath(new URL('bench.src.js', import.meta.url))], bundle: true, format: 'esm', minify: true, write: false });
const page = `<!doctype html><meta charset="utf-8"><title>BLAKE3 in this browser</title><pre id="out" style="font:13px monospace">policy: holospace ${release}\n</pre><script type="module">${outputFiles[0].text}</script>`;
createServer((request, response) => { response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': policy }); response.end(page); })
  .listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}/ under holospace ${release}'s View policy`));
