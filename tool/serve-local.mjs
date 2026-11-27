#!/usr/bin/env node
// Serve apps and their store from one address each, for testing on this machine.
//
//   node tool/serve-local.mjs <store folder> <port>=<app port>...
//
// `prism-code run` serves an app's page with `connect-src 'self'`, so the page may fetch only from its own address.
// Each <port> here passes every request to the app at <app port> unchanged, its policy included, and answers
// /store/<64 hex> from the store folder, so the page's store is its own address and nothing is loosened. Point the
// page at it with `uothree view <app> --store http://127.0.0.1:<port>/store/`. 127.0.0.1 only.
import { createServer, request as forward } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const [folder, ...pairs] = process.argv.slice(2);
const root = resolve(folder);
for (const pair of pairs) {
  const [port, app] = pair.split('=').map(Number);
  createServer((request, response) => {
    const path = new URL(request.url, 'http://127.0.0.1').pathname;
    const hit = /^\/store\/([0-9a-f]{64})$/.exec(path);
    if (hit) {
      const file = join(root, hit[1]);
      if (request.method !== 'GET' || !existsSync(file)) { response.writeHead(404).end(); return; }
      response.writeHead(200, { 'content-type': 'application/octet-stream', 'cache-control': 'public, max-age=31536000, immutable' });
      response.end(readFileSync(file));
      return;
    }
    const upstream = forward({ host: '127.0.0.1', port: app, path: request.url, method: request.method, headers: { ...request.headers, host: `127.0.0.1:${app}` } }, (answer) => {
      response.writeHead(answer.statusCode, answer.headers);
      answer.pipe(response);
    });
    upstream.on('error', () => { if (!response.headersSent) response.writeHead(502); response.end(); });
    request.pipe(upstream);
  }).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}/ -> app ${app}, store ${root}`));
}
