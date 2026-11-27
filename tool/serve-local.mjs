#!/usr/bin/env node
// Serve apps and their store from one address each, for testing on this machine.
//
//   node tool/serve-local.mjs <store folder> [--rate <MB/s>] <port>=<app port>...
//
// `prism-code run` serves an app's page with `connect-src 'self'`, so the page may fetch only from its own address.
// Each <port> here passes every request to the app at <app port> unchanged, its policy included, and answers
// /store/<64 hex> and /store/<64 hex>.pieces from the store folder, so the page's store is its own address and nothing
// is loosened. Point the page at it with `uothree view <app> --store http://127.0.0.1:<port>/store/`.
// `--rate` sends store objects no faster than that, in 256 KiB parts, to measure as over a network. 127.0.0.1 only.
import { createServer, request as forward } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { holospacePolicy } from './holospace-policy.mjs';

const given = process.argv.slice(2);
const holospaceArg = given.includes('--holospace-policy');
const args = given.filter((a) => a !== '--holospace-policy');
const rateAt = args.indexOf('--rate');
const rate = rateAt < 0 ? 0 : Number(args[rateAt + 1]) * 1048576;
const [folder, ...pairs] = args.filter((_, i) => rateAt < 0 || (i !== rateAt && i !== rateAt + 1));
const root = resolve(folder);
const PART = 262144;

// One link for every answer at once, as a network is: a part may go only when the link is free, and takes its time.
let linkFreeAt = 0;
function send(response, bytes) {
  response.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': String(bytes.length), 'cache-control': 'no-store' });
  if (!rate) { response.end(bytes); return; }
  let at = 0;
  const next = () => {
    if (at >= bytes.length) { response.end(); return; }
    const part = bytes.subarray(at, at + PART);
    const start = Math.max(Date.now(), linkFreeAt);
    linkFreeAt = start + (part.length / rate) * 1000;
    at += part.length;
    setTimeout(() => { response.write(part); next(); }, linkFreeAt - Date.now());
  };
  next();
}

// With --holospace-policy, the page is served under holospace's own View policy (holospace-policy.mjs), with this
// address added to connect-src and nothing else changed; its scripts and stylesheet are inlined into one document, as
// holospace inlines a View, because that policy gives scripts no 'self'. WebAssembly and blob: workers may then run,
// as in a holospace frame. It is not the frame itself: the page is not sandboxed and has no holospace store.
const holospace = holospaceArg ? holospacePolicy() : null;
const get = (port, path) => new Promise((done, fail) => forward({ host: '127.0.0.1', port, path }, (answer) => { const parts = []; answer.on('data', (p) => parts.push(p)); answer.on('end', () => done(Buffer.concat(parts).toString('utf8'))); }).on('error', fail).end());
/** The app's page as one document: each script and stylesheet it names written into it. */
async function page(app, port) {
  let html = await get(app, '/');
  const file = (name) => get(app, `/${name.replace(/^\.?\//, '')}`);
  for (const tag of html.match(/<script\b[^>]*\bsrc="[^"]+"[^>]*><\/script>/g) ?? []) {
    const code = (await file(/src="([^"]+)"/.exec(tag)[1])).replace(/<\/script/gi, '<\\/script');
    const opening = `<script${/type="module"/.test(tag) ? ' type="module"' : ''}>`;
    html = html.replace(tag, () => `${opening}${code}</script>`);
  }
  for (const tag of html.match(/<link\b[^>]*rel="stylesheet"[^>]*>/g) ?? []) {
    const css = await file(/href="([^"]+)"/.exec(tag)[1]);
    html = html.replace(tag, () => `<style>${css}</style>`);
  }
  return { html, policy: holospace.withStore(`http://127.0.0.1:${port}`) };
}

for (const pair of pairs) {
  const [port, app] = pair.split('=').map(Number);
  createServer(async (request, response) => {
    const path = new URL(request.url, 'http://127.0.0.1').pathname;
    if (holospace && request.method === 'GET' && (path === '/' || path === '/index.html')) {
      try {
        const { html, policy } = await page(app, port);
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': policy, 'cache-control': 'no-store' });
        response.end(html);
      } catch { response.writeHead(502).end(); }
      return;
    }
    const hit = /^\/store\/([0-9a-f]{64}(?:\.pieces)?)$/.exec(path);
    if (hit) {
      const file = join(root, hit[1]);
      if (request.method !== 'GET' || !existsSync(file)) { response.writeHead(404).end(); return; }
      send(response, readFileSync(file));
      return;
    }
    const upstream = forward({ host: '127.0.0.1', port: app, path: request.url, method: request.method, headers: { ...request.headers, host: `127.0.0.1:${app}` } }, (answer) => {
      response.writeHead(answer.statusCode, answer.headers);
      answer.pipe(response);
    });
    upstream.on('error', () => { if (!response.headersSent) response.writeHead(502); response.end(); });
    request.pipe(upstream);
  }).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}/ -> app ${app}, store ${root}${rate ? `, at ${rate / 1048576} MB/s` : ''}`));
}
