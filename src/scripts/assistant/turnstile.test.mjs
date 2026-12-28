import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Guard } from './turnstile.ts';

test('question annulée puis reposée : le jeton arrive à la nouvelle', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
  let deliver;
  globalThis.window = { turnstile: { render: (_, options) => ((deliver = options.callback), 'w1'), reset() {} } };
  t.after(() => delete globalThis.window);
  const settle = () => new Promise((r) => setImmediate(r));
  const guard = new Guard({ clientWidth: 400 }, 'cle', 'fr');

  const old = new AbortController();
  const first = guard.take(old.signal).catch(() => 'abandon');
  await settle();
  old.abort();
  const second = guard.take(new AbortController().signal).catch(() => 'abandon');
  await settle();
  t.mock.timers.tick(250); // l'ancien minuteur constate l'annulation
  assert.equal(await first, 'abandon');
  deliver('jeton');
  await settle();
  t.mock.timers.tick(12_250); // sans jeton reçu, la nouvelle question abandonnerait ici
  assert.equal(await second, 'jeton');
});
