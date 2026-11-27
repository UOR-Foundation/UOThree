#!/usr/bin/env node
// Receive scene JSON posted from a browser page, for testing the translator on live Three.js pages.
//
//   node tool/capture-server.mjs <out-dir> [port]
//
// It listens on 127.0.0.1 only and writes each POST /scene?name=<name> body to <out-dir>/<name>.json.
// tool/capture-page.js is the script to run in the page: it re-runs the page's own module script with Three's
// devtools hook set, takes the largest scene that was made, and posts scene.toJSON() here.
import { createServer } from 'node:http';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const out = resolve(process.argv[2] ?? 'captured');
const port = Number(process.argv[3] ?? 4466);
mkdirSync(out, { recursive: true });
const RELEASE = 'r187';
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', wasm: 'application/wasm', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml', gif: 'image/gif', glb: 'model/gltf-binary', gltf: 'model/gltf+json' };

createServer((request, response) => {
  // A public page may post to this machine only with these answers (CORS, and Chrome's private network check).
  response.setHeader('Access-Control-Allow-Origin', '*');
  response.setHeader('Access-Control-Allow-Headers', 'content-type');
  response.setHeader('Access-Control-Allow-Private-Network', 'true');
  if (request.method === 'OPTIONS') { response.writeHead(204).end(); return; }
  const url = new URL(request.url, 'http://127.0.0.1');
  // A browser will not let a public page post to this machine. So the page is read through this server instead:
  // every GET is answered with that file of the pinned Three.js release, read from its repository, and the page and
  // the receiver share one origin. GitHub serves every file as text, so the type is set here from the name.
  if (request.method === 'GET') {
    const type = TYPES[url.pathname.slice(url.pathname.lastIndexOf('.') + 1).toLowerCase()] ?? 'application/octet-stream';
    fetch(`https://raw.githubusercontent.com/mrdoob/three.js/${RELEASE}${url.pathname}`).then(async (upstream) => {
      response.writeHead(upstream.status, { 'content-type': type });
      response.end(Buffer.from(await upstream.arrayBuffer()));
    }, () => response.writeHead(502).end('upstream failed'));
    return;
  }
  const name = url.searchParams.get('name') ?? '';
  if (request.method !== 'POST' || url.pathname !== '/scene' || !/^[a-z0-9_]{1,80}$/.test(name)) { response.writeHead(400).end('bad request'); return; }
  const chunks = [];
  request.on('data', (chunk) => chunks.push(chunk));
  request.on('end', () => {
    const body = Buffer.concat(chunks);
    writeFileSync(join(out, `${name}.json`), body);
    console.log(`${name} ${body.length} bytes`);
    response.writeHead(200).end(String(body.length));
  });
}).listen(port, '127.0.0.1', () => console.log(`listening on 127.0.0.1:${port}, writing to ${out}`));
