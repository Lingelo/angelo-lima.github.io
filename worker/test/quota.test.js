import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QuotaStore } from '../src/quota.js';
import { fakeStorage, NOW } from './helpers.js';

const LIMITS = { perVisitor: 15, total: 60 };
function make(now = NOW) {
  const clock = { now };
  const storage = fakeStorage();
  return { clock, storage, store: new QuotaStore({ storage, now: () => clock.now }) };
}
const rows = (storage, table) => storage.sql.exec(`SELECT * FROM ${table}`).toArray();

test('40 requêtes simultanées du même visiteur : 15 passent', async () => {
  const { store } = make();
  const r = await Promise.all(Array.from({ length: 40 }, () => store.take('v', LIMITS)));
  assert.equal(r.filter((x) => x.ok).length, 15);
  assert.ok(r.filter((x) => !x.ok).every((x) => x.reason === 'visitor_quota'));
});

test('100 visiteurs simultanés : 60 passent, le total ne déborde pas', async () => {
  const { store, storage } = make();
  const r = await Promise.all(Array.from({ length: 100 }, (_, i) => store.take(`v${i}`, LIMITS)));
  assert.equal(r.filter((x) => x.ok).length, 60);
  assert.ok(r.filter((x) => !x.ok).every((x) => x.reason === 'site_quota'));
  assert.equal(rows(storage, 'used').find((x) => x.who === 'total').n, 60);
});

test('un refus n’écrit rien', async () => {
  const { store, storage } = make();
  await store.take('v', { perVisitor: 1, total: 60 });
  const before = JSON.stringify(rows(storage, 'used'));
  await store.take('v', { perVisitor: 1, total: 60 });
  assert.equal(JSON.stringify(rows(storage, 'used')), before);
});

test('un plafond à zéro coupe tout', async () => {
  const { store } = make();
  assert.deepEqual(await store.take('v', { perVisitor: 15, total: 0 }), { ok: false, reason: 'site_quota' });
});

test('l’empreinte reçue n’est pas stockée telle quelle, et change chaque jour', async () => {
  const { store, storage, clock } = make();
  await store.take('empreinte', LIMITS);
  const first = rows(storage, 'used').find((x) => x.who !== 'total').who;
  assert.ok(!JSON.stringify(rows(storage, 'used')).includes('empreinte'));
  clock.now += 86_400_000;
  await store.take('empreinte', LIMITS);
  const all = rows(storage, 'used').filter((x) => x.who !== 'total');
  assert.equal(all.length, 1, 'la veille est effacée');
  assert.notEqual(all[0].who, first);
});

test('minuit passe pendant le hachage : la question compte pour le nouveau jour', async () => {
  const { store, storage, clock } = make(Date.parse('2026-12-28T23:59:59.999Z'));
  const pending = store.take('v', { perVisitor: 1, total: 60 }); // s'arrête au calcul de l'empreinte
  clock.now += 1;
  assert.ok((await pending).ok);
  assert.deepEqual(rows(storage, 'used').map((x) => [x.day, x.n]), [['2026-12-29', 1], ['2026-12-29', 1]]);
  assert.deepEqual(await store.take('v', { perVisitor: 1, total: 60 }), { ok: false, reason: 'visitor_quota' });
});

test('minuit UTC : compteurs remis à zéro, alarme posée pour effacer sans visite', async () => {
  const { store, storage, clock } = make(Date.parse('2026-12-28T23:59:59Z'));
  assert.ok((await store.take('v', { perVisitor: 1, total: 60 })).ok);
  assert.equal(storage.alarm, Date.parse('2026-12-29T00:00:00Z'));
  clock.now += 1000;
  store.purge(); // ce que fait l’alarme
  assert.deepEqual([rows(storage, 'used'), rows(storage, 'salt')], [[], []]);
  assert.ok((await store.take('v', { perVisitor: 1, total: 60 })).ok);
});
