// Run in a Three.js example page (browser console), with tool/capture-server.mjs listening.
// It sets Three's own devtools hook, runs the page's module script again so every Scene made is seen, waits for
// assets, and posts the largest scene's toJSON() to the local receiver. Nothing leaves this machine.
(async (waitMs = 9000, receiver = 'http://127.0.0.1:4466') => {
  const name = location.pathname.split('/').pop().replace('.html', '');
  const seen = [];
  window.__THREE_DEVTOOLS__ = new EventTarget();
  window.__THREE_DEVTOOLS__.addEventListener('observe', (event) => seen.push(event.detail));
  const source = [...document.querySelectorAll('script[type=module]')].map((s) => s.textContent).join('\n');
  const absolute = source.replace(/(from\s+|import\(\s*)(['"])(\.\.?\/[^'"]+)\2/g, (_, lead, quote, path) => `${lead}${quote}${new URL(path, location.href).href}${quote}`);
  await import(URL.createObjectURL(new Blob([absolute], { type: 'text/javascript' })));
  await new Promise((done) => setTimeout(done, waitMs));
  const count = (object) => { let n = 0; object.traverse(() => { n += 1; }); return n; };
  const scenes = seen.filter((o) => o && o.isScene).sort((a, b) => count(b) - count(a));
  if (!scenes.length) return { name, error: 'no scene was made' };
  scenes[0].updateMatrixWorld(true);
  const body = JSON.stringify(scenes[0].toJSON());
  const answer = await fetch(`${receiver}/scene?name=${name}`, { method: 'POST', body });
  return { name, scenes: scenes.length, objects: count(scenes[0]), bytes: body.length, posted: answer.status };
})();
