import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const ORIGIN = 'https://angelo-lima.fr';

/** public/sw.js, exécuté avec un faux navigateur. `stored` : ce qu'il a mis en cache. */
function serviceWorker() {
  const listeners = {};
  const stored = [];
  const cache = { match: async () => undefined, put: (request) => stored.push(request.url) };
  runInNewContext(readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8'), {
    self: { location: { origin: ORIGIN }, addEventListener: (name, f) => (listeners[name] = f) },
    caches: { open: async () => cache },
    fetch: async () => new Response('ok'),
    URL,
    console,
  });
  return {
    stored,
    /** Vrai si le service worker a répondu à la place du navigateur. */
    async get(path) {
      let answer;
      listeners.fetch({ request: { method: 'GET', url: ORIGIN + path, headers: new Headers({ accept: '*/*' }) }, respondWith: (r) => (answer = r) });
      await answer;
      return Boolean(answer);
    },
  };
}

test('fichiers de l’assistant : laissés au navigateur, jamais mis en cache', async () => {
  const sw = serviceWorker();
  for (const path of ['/assets/assistant/search-fr.json?v=0123456789', '/assets/assistant/catalogue-en.json']) assert.equal(await sw.get(path), false, path);
  assert.deepEqual(sw.stored, []);
});

test('les autres fichiers restent servis et gardés par le service worker', async () => {
  const sw = serviceWorker();
  assert.equal(await sw.get('/assets/css/dark-theme.css'), true);
  assert.deepEqual(sw.stored, [`${ORIGIN}/assets/css/dark-theme.css`]);
});
