import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ABOUT } from '../../lib/assistant/about.mjs';
import { buildIndex } from '../../lib/assistant/search.mjs';
import { articleFields, articlesToSend, askWorker, fallbackAnswer, fallbackSources, findArticles, safeUrl } from './client.ts';
import { TEXTS } from './texts.ts';

const WORKER = 'https://worker.test/';
const BODY = { question: 'Q ?', lang: 'fr', history: [], articles: [], token: 'jeton' };
const settle = () => new Promise((r) => setImmediate(r));
/** Résultat d'une promesse, ou « en attente » : un test ne reste jamais bloqué sur une protection absente. */
const state = (promise) => Promise.race([promise, settle().then(settle).then(() => 'en attente')]);

/** fetch sans réponse : comme le vrai, il n'échoue que si son signal est annulé. */
const hanging = (_, { signal } = {}) => new Promise((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason)));

/** Remplace fetch par un flux que le test écrit morceau par morceau. Le signal coupe aussi le corps. */
function worker(t) {
  let out;
  t.mock.method(globalThis, 'fetch', async (_, { signal } = {}) => {
    const body = new ReadableStream({
      start(c) {
        out = c;
        signal?.addEventListener('abort', () => c.error(signal.reason));
      },
    });
    return new Response(body);
  });
  const seen = [];
  const answer = askWorker(WORKER, BODY, new AbortController().signal, (text, sources) => seen.push([text, sources.length]));
  return {
    seen,
    end: answer.catch((e) => e.code),
    /** Un seul morceau réseau, quel que soit le nombre de lignes. */
    push: (...lines) => out.enqueue(new TextEncoder().encode(lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l)) + '\n').join(''))),
    close: () => out.close(),
    lose: () => out.error(new TypeError('network error')),
  };
}

const source = (id, url) => ({ s: { id, url, title: `Titre ${id}`, date: '2026-01-01' } });

test('signal déjà annulé : la question ne part pas', async (t) => {
  const sent = t.mock.method(globalThis, 'fetch', async () => new Response('{"d":"Oui"}\n{"done":true}\n'));
  const events = [];
  await assert.rejects(askWorker(WORKER, BODY, AbortSignal.abort(), (text) => events.push(text)), { code: 'down' });
  assert.deepEqual([sent.mock.callCount(), events], [0, []]);

  const answer = await askWorker(WORKER, BODY, new AbortController().signal, () => {});
  assert.deepEqual([sent.mock.callCount(), answer.text], [1, 'Oui']);
});

test('adresses : seules les pages internes connues deviennent des liens', () => {
  for (const url of ['/fr/article/', '/en/article/', '/fr/mod%C3%A8les-ouverts/', '/aboutme/', '/en/aboutme/']) assert.ok(safeUrl(url), url);
  const refused = ['javascript:alert(1)', 'https://pirate.test/fr/x/', '//pirate.test/', '/\\pirate.test/', '/fr/x\\y/', '/fr/x/y/', '/fr/x/?q=1', '/fr/x/#a', '/fr/x', '/de/x/', '/tags/', ' /fr/x/', '/fr/x/\n', '', undefined, null, 42, ['/fr/x/']];
  for (const url of refused) assert.ok(!safeUrl(url), String(url));
});

test('flux : une source à l’adresse refusée n’atteint jamais la page', async (t) => {
  const w = worker(t);
  w.push(source(1, 'https://pirate.test/'), source(2, 'javascript:alert(1)'), source(3, '/fr/article/'), { d: 'Oui [1][2][3]' }, { done: true });
  const { text, sources } = await w.end;
  assert.equal(text, 'Oui [1][2][3]');
  assert.deepEqual(sources.map((s) => s.url), ['/fr/article/']);
});

test('flux : erreur annoncée par le Worker, avec ou sans texte déjà reçu', async (t) => {
  const cut = worker(t);
  cut.push({ d: 'Début' });
  await settle();
  cut.push({ error: 'model' });
  assert.equal(await state(cut.end), 'cut');

  const down = worker(t);
  down.push({ error: 'empty' });
  assert.equal(await state(down.end), 'down');
});

test('flux : texte et erreur dans le même morceau, le texte est rendu avant la coupure', async (t) => {
  for (const failure of [{ error: 'model' }, 'ligne illisible']) {
    const w = worker(t);
    w.push(source(1, '/fr/article/'), { d: 'Début ' }, { d: 'de réponse' }, failure);
    assert.equal(await state(w.end), 'cut');
    assert.deepEqual(w.seen.at(-1), ['Début de réponse', 1]);
  }
});

test('flux : fermé ou perdu sans {done}, la réponse n’est jamais annoncée complète', async (t) => {
  for (const stop of ['close', 'lose']) {
    const w = worker(t);
    w.push({ d: 'Une phrase entière.' });
    await settle();
    w[stop]();
    assert.equal(await state(w.end), 'cut', stop);
  }
});

test('délai : 30 s sans nouvelle du Worker, avant la réponse puis au milieu', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(globalThis, 'fetch', hanging);
  const silent = askWorker(WORKER, BODY, new AbortController().signal, () => {}).catch((e) => e.code);
  t.mock.timers.tick(29_999);
  assert.equal(await state(silent), 'en attente');
  t.mock.timers.tick(1);
  assert.equal(await state(silent), 'down');

  const w = worker(t);
  await settle();
  t.mock.timers.tick(20_000);
  w.push({ d: 'Début' });
  await settle();
  t.mock.timers.tick(29_999); // 50 s au total : chaque morceau relance le délai
  assert.equal(await state(w.end), 'en attente');
  t.mock.timers.tick(1);
  assert.equal(await state(w.end), 'cut');
});

const DARK = { slug: 'dark-factory', title: 'La dark factory', date: '2026-01-01', tags: ['IA'], body: 'Une dark factory est une usine logicielle qui tourne sans personne devant l’écran.' };

test('index : en suspens ou en échec, il est abandonné, puis redemandé à la question suivante', async (t) => {
  const limits = [];
  let expire;
  t.mock.method(AbortSignal, 'timeout', (ms) => {
    limits.push(ms);
    const own = new AbortController();
    expire = () => own.abort(new DOMException('trop long', 'TimeoutError'));
    return own.signal;
  });
  const sent = t.mock.method(globalThis, 'fetch', hanging);
  const find = () => findArticles('/index.json', 'dark factory', '').catch(() => 'échec');

  const first = find();
  assert.equal(await state(first), 'en attente');
  expire?.();
  assert.equal(await state(first), 'échec');
  assert.ok(limits[0] >= 5000 && limits[0] <= 12_000, String(limits));

  const broken = [
    async () => new Response('', { status: 404 }),
    async () => new Response('<html>'),
    async () => {
      throw new TypeError('réseau');
    },
  ];
  for (const reply of broken) {
    sent.mock.mockImplementation(reply);
    assert.equal(await state(find()), 'échec');
  }
  sent.mock.mockImplementation(async () => Response.json(buildIndex([DARK])));
  assert.equal((await find())[0].doc.slug, 'dark-factory');
  assert.equal(sent.mock.callCount(), 5);
  await find();
  assert.equal(sent.mock.callCount(), 5, 'un index reçu n’est pas redemandé');
});

const FOUND = [{ doc: DARK, score: 1, parts: [0] }];
const found = (...slugs) => slugs.map((slug, i) => ({ doc: { ...DARK, slug }, parts: [i] }));

test('article affiché : toujours en tête, même absent des résultats ou sans recherche', () => {
  const slugs = (list) => list.map((a) => a.slug);
  const absent = articlesToSend(found('prix', 'facture', 'autre'), 'orca', []);
  assert.deepEqual(absent[0], { slug: 'orca', parts: [] });
  assert.deepEqual(slugs(absent), ['orca', 'prix', 'facture']);

  const present = articlesToSend(found('prix', 'orca', 'facture'), 'orca', [4, 1]);
  assert.deepEqual(present[0], { slug: 'orca', parts: [4, 1] });
  assert.deepEqual(slugs(present), ['orca', 'prix', 'facture'], 'une seule fois');

  assert.deepEqual(articlesToSend(undefined, 'orca', []), [{ slug: 'orca', parts: [] }]);
});

test('article affiché : désigné au Worker, seulement s’il y en a un', () => {
  assert.deepEqual(articleFields(found('prix'), 'orca', [2]), { articles: [{ slug: 'orca', parts: [2] }, { slug: 'prix', parts: [0] }], reading: 'orca' });
  assert.deepEqual(articleFields(undefined, 'orca', []), { articles: [{ slug: 'orca', parts: [] }], reading: 'orca' });
  assert.deepEqual(articleFields(found('prix'), '', []), { articles: [{ slug: 'prix', parts: [0] }] });
});

test('sans article affiché : les résultats de la recherche, 8 au plus', () => {
  const many = found(...'abcdefghij');
  assert.deepEqual(articlesToSend(many), many.slice(0, 8).map(({ doc, parts }) => ({ slug: doc.slug, parts })));
  assert.deepEqual(articlesToSend(undefined), []);
});

test('article affiché : ses meilleures sections, 3 au plus, même quand d’autres articles répondent mieux', async (t) => {
  const pad = 'Une phrase de remplissage, sans rapport, qui donne de la longueur. '.repeat(3);
  const article = (slug, title, body) => ({ slug, title, date: '2026-01-01', tags: [], body });
  const docs = [
    article('orca', 'Orca', `${pad}\n\n## Prix\n\nLe tarif est de 20 euros. ${pad}\n\n## Hors ligne\n\nUn modèle local suffit. ${pad}`),
    ...Array.from({ length: 12 }, (_, i) => article(`tarif-${i}`, 'Tarif, tarif, tarif', `Tarif du mois. ${pad}`)),
  ];
  t.mock.method(globalThis, 'fetch', async () => Response.json(buildIndex(docs)));
  const url = '/articles.json';
  const { findArticles, findSections } = await import('./client.ts?neuf'); // l'index d'un autre test y est absent

  assert.ok(!(await findArticles(url, 'Quel tarif ?', '')).some(({ doc }) => doc.slug === 'orca'), 'la recherche seule l’oublie');
  assert.deepEqual(await findSections(url, 'orca', 'Quel tarif ?', ''), [1]);
  assert.deepEqual(await findSections(url, 'orca', 'bacalhau', ''), []);
  assert.deepEqual(await findSections(url, 'orca', 'et en local ?', 'Quel tarif ?'), [2, 1], 'une suite garde le sujet d’avant');
  assert.ok((await findSections(url, 'orca', 'remplissage', '')).length <= 3);
});

test('secours : une question sur Angelo mène d’abord à sa page À propos', () => {
  for (const [lang, question] of [['fr', 'Qui est Angelo ?'], ['fr', 'Qui est l’auteur ?'], ['en', 'Who is the author?']]) {
    const [about, article] = fallbackSources(FOUND, question, lang);
    assert.deepEqual([about.id, about.url, about.title], [1, ABOUT[lang].url, ABOUT[lang].title]);
    assert.equal(article.url, `/${lang}/dark-factory/`);
    assert.ok(safeUrl(about.url));
    assert.equal(fallbackSources([], question, lang).length, 1, 'même si la recherche ne trouve rien');
  }
  assert.deepEqual(fallbackSources(FOUND, 'Une dark factory ?', 'fr').map((s) => s.url), ['/fr/dark-factory/']);
});

test('secours : la phrase ne contredit jamais les articles affichés', () => {
  for (const lang of ['fr', 'en']) {
    const t = TEXTS[lang];
    const cited = [{ id: 7, url: `/${lang}/cite/`, title: 'Cité', date: '' }];
    const base = { code: 'cut', question: 'bacalhau', lang, partial: 'Début [7]', partialSources: cited };

    for (const found of [[], undefined]) {
      const kept = fallbackAnswer(t, { ...base, found });
      assert.deepEqual([kept.text, kept.sources, kept.notice], ['Début', cited, t.failures.cut]);
    }
    const closest = fallbackAnswer(t, { ...base, found: FOUND });
    assert.deepEqual([closest.sources.map((s) => s.url), closest.notice], [[`/${lang}/dark-factory/`], `${t.failures.cut} ${t.found}`]);

    const nothing = { ...base, code: 'down', partial: '', partialSources: [] };
    assert.equal(fallbackAnswer(t, { ...nothing, found: [] }).notice, `${t.failures.down} ${t.notFound}`);
    assert.equal(fallbackAnswer(t, { ...nothing, found: undefined }).notice, `${t.failures.down} ${t.noSearch}`);
  }
});
