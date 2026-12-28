import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Guard } from './turnstile.ts';

const settle = () => new Promise((r) => setImmediate(r));
/** Résultat d'une promesse, ou « en attente » : un test ne reste jamais bloqué sur une protection absente. */
const state = (promise) => Promise.race([promise, settle().then(() => 'en attente')]);

/** Page sans Turnstile : le test décide quand chaque balise script finit de charger. */
function page(t) {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'] });
  const scripts = [];
  const renders = [];
  const api = { render: (_, options) => `w${renders.push(options)}`, reset() {} };
  globalThis.window = {};
  globalThis.document = {
    createElement: () => {
      const s = { removed: false, remove: () => (s.removed = true) };
      return s;
    },
    head: { append: (s) => scripts.push(s) },
  };
  t.after(() => {
    delete globalThis.window;
    delete globalThis.document;
  });
  const guard = new Guard({ clientWidth: 400 }, 'cle', 'fr');
  return {
    api,
    scripts,
    renders,
    take: (signal = new AbortController().signal) => guard.take(signal).catch(() => 'abandon'),
    load: async (script) => {
      window.turnstile = api;
      script?.onload();
      await settle();
    },
  };
}

test('question annulée puis reposée : le jeton arrive à la nouvelle', async (t) => {
  const p = page(t);
  window.turnstile = p.api;
  const old = new AbortController();
  const first = p.take(old.signal);
  await settle();
  old.abort();
  const second = p.take();
  await settle();
  t.mock.timers.tick(250); // l'ancien minuteur constate l'annulation
  assert.equal(await state(first), 'abandon');
  p.renders[0].callback('jeton');
  await settle();
  t.mock.timers.tick(12_250); // sans jeton reçu, la nouvelle question abandonnerait ici
  assert.equal(await state(second), 'jeton');
});

test('script en suspens : abandon après 12 s, puis nouvel essai avec un seul widget', async (t) => {
  const p = page(t);
  const first = p.take();
  await settle();
  t.mock.timers.tick(11_999);
  assert.equal(await state(first), 'en attente');
  t.mock.timers.tick(1);
  assert.equal(await state(first), 'abandon');
  assert.ok(p.scripts[0].removed);

  const second = p.take();
  await settle();
  assert.equal(p.scripts.length, 2, 'le script est redemandé');
  assert.notEqual(p.scripts[1].src, p.scripts[0].src, 'à la même adresse, Chrome réutiliserait la requête en suspens');
  for (const { src } of p.scripts) assert.match(src, /^https:\/\/challenges\.cloudflare\.com\/turnstile\/v0\/api\.js\?render=explicit(&|$)/);
  await p.load(p.scripts[0]); // le premier arrive en retard
  await p.load(p.scripts[1]);
  assert.equal(p.renders.length, 1);
  p.renders[0].callback('jeton');
  assert.equal(await state(second), 'jeton');
});

test('question annulée pendant le chargement : libérée tout de suite, le chargement continue pour la suivante', async (t) => {
  const p = page(t);
  const own = new AbortController();
  const first = p.take(own.signal);
  await settle();
  own.abort();
  assert.equal(await state(first), 'abandon');

  const second = p.take();
  await p.load(p.scripts[0]);
  assert.deepEqual([p.scripts.length, p.renders.length], [1, 1]);
  p.renders[0].callback('jeton');
  assert.equal(await state(second), 'jeton');
});

test('script lent puis widget muet : 12 s en tout, pas 12 s de plus', async (t) => {
  const p = page(t);
  const question = p.take();
  t.mock.timers.tick(10_000);
  await p.load(p.scripts[0]);
  t.mock.timers.tick(2500);
  assert.equal(await state(question), 'abandon');
});

test('widget qui plante à l’affichage : l’échec n’est pas gardé en mémoire', async (t) => {
  const p = page(t);
  window.turnstile = {
    render() {
      throw new Error('conteneur');
    },
  };
  assert.equal(await state(p.take()), 'abandon');
  window.turnstile = p.api;
  const second = p.take();
  await settle();
  p.renders[0]?.callback('jeton');
  assert.equal(await state(second), 'jeton');
});
