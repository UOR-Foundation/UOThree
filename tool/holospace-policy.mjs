// Holospace's own policy for a View: the Content-Security-Policy its shell gives every app's page.
//
// Read, not copied, from the holospace shell release prism-code keeps on this machine
// (~/.prism/cache/holospace-shell/release.json names it; view.mjs exports VIEW_POLICY), so a test page here runs under
// exactly the rules a holospace frame applies. `withStore(origin)` adds one origin to connect-src and changes nothing
// else: a holospace frame reaches stores over https only, and a store on this machine is http.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export function holospacePolicy() {
  const root = join(homedir(), '.prism', 'cache', 'holospace-shell');
  const release = JSON.parse(readFileSync(join(root, 'release.json'), 'utf8'));
  const id = release.release ?? release.id ?? release.name ?? Object.values(release).find((v) => typeof v === 'string' && /^[0-9a-f]{16}$/.test(v));
  const source = readFileSync(join(root, 'releases', id, 'view.mjs'), 'utf8');
  const policy = /export const VIEW_POLICY = "([^"]+)"/.exec(source)?.[1];
  if (!policy) throw new Error(`holospace ${id}'s view.mjs names no VIEW_POLICY`);
  return {
    release: id,
    policy,
    withStore: (origin) => policy.replace(/connect-src ([^;]+);/, (_, sources) => `connect-src ${sources} ${origin};`),
  };
}
