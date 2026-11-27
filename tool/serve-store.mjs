#!/usr/bin/env node
// Serve a Prism store folder on this machine, for testing a page outside holospace.
//
//   node tool/serve-store.mjs <store folder> [port]
//
// Listens on 127.0.0.1 only. An object is GET /<64 hex>, served as bytes, cacheable for a year: a label names its bytes
// for ever. Any page may read it (CORS). A holospace frame cannot reach it: its policy allows https only.
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(process.argv[2] ?? 'store');
const port = Number(process.argv[3] ?? 4540);
createServer((request, response) => {
  response.setHeader('Access-Control-Allow-Origin', '*');
  response.setHeader('Access-Control-Allow-Private-Network', 'true');
  const name = new URL(request.url, 'http://127.0.0.1').pathname.slice(1);
  if (request.method === 'OPTIONS') { response.writeHead(204).end(); return; }
  if (request.method !== 'GET' || !/^[0-9a-f]{64}$/.test(name) || !existsSync(join(root, name))) { response.writeHead(404).end(); return; }
  response.writeHead(200, { 'content-type': 'application/octet-stream', 'cache-control': 'public, max-age=31536000, immutable' });
  response.end(readFileSync(join(root, name)));
}).listen(port, '127.0.0.1', () => console.log(`store ${root} at http://127.0.0.1:${port}/`));
