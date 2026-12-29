import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerStream, AnswerFilter, SseReader } from '../src/answer.js';
import { sseStream } from '../dev/fake-model.js';
import { events, gemma, textOf } from './helpers.js';

const SOURCES = [11, 22, 3].map((id) => ({ id, url: `/fr/a${id}/`, title: `A${id}`, date: '2026-01-01' }));

/** Passe le texte en morceaux de `size` caractères. */
function run(text, size = Infinity) {
  const f = new AnswerFilter(SOURCES);
  let out = '';
  const cited = [];
  for (let i = 0; i < text.length; i += size) {
    const r = f.push(text.slice(i, i + size));
    out += r.text;
    cited.push(...r.sources.map((s) => s.id));
  }
  const last = f.push('', true);
  return { text: out + last.text, cited: [...cited, ...last.sources.map((s) => s.id)] };
}

const CASES = [
  ['groupe', 'Oui [11, 22].', 'Oui [11][22].', [11, 22]],
  ['point-virgule et espaces', 'Oui [ 11 ;22 ].', 'Oui [11][22].', [11, 22]],
  ['numéro inconnu', 'Oui [99].', 'Oui.', []],
  ['groupe en partie inconnu', 'Oui [99, 3] fin', 'Oui [3] fin', [3]],
  ['répétition', 'A [3] B [3]', 'A [3] B [3]', [3]],
  ['code en ligne intact', 'Écris `arr[0]` puis [3]', 'Écris `arr[0]` puis [3]', [3]],
  ['bloc de code intact', '```\nx[11]\ny[99]\n```\nfin [11]', '```\nx[11]\ny[99]\n```\nfin [11]', [11]],
  ['accent grave jamais fermé', 'un ` seul\npuis [99] et [3]', 'un ` seul\npuis et [3]', [3]],
  ['crochet ordinaire', 'une liste [à faire] ici', 'une liste [à faire] ici', []],
  ['réponse coupée dans une citation', 'Oui [11, 2', 'Oui', []],
  ['raisonnement retiré', '<think>secret [11]</think>Oui [3]', 'Oui [3]', [3]],
  ['chevron ordinaire', 'si a < b et <th> ok', 'si a < b et <th> ok', []],
];

for (const [name, input, text, cited] of CASES) {
  test(`citations : ${name}, quel que soit le découpage`, () => {
    for (const size of [Infinity, 1, 2, 3, 5, 7]) assert.deepEqual(run(input, size), { text, cited }, `morceaux de ${size}`);
  });
}

test('SSE : lignes et caractères accentués coupés, deux formes de morceaux', () => {
  const raw = new TextEncoder().encode(
    'data: {"response":"été "}\n\n: commentaire\ndata: {"choices":[{"delta":{"content":"à Paris","reasoning_content":"non"}}]}\n\ndata: {"choices":[{"delta":{"content":null}}],"usage":{}}\n\ndata: [DONE]\n\n',
  );
  for (const size of [1, 2, 3, 50, 1000]) {
    const r = new SseReader();
    let text = '';
    for (let i = 0; i < raw.length; i += size) text += r.push(raw.slice(i, i + size));
    assert.equal(text + r.push(), 'été à Paris');
  }
});

test('flux : la source arrive avant le texte qui la cite', async () => {
  const list = await events(new Response(answerStream(sseStream('Oui [11, 22] et [99].'), SOURCES)));
  const at = list.findIndex((e) => e.s?.id === 11);
  assert.ok(at >= 0 && at < list.findIndex((e) => e.d?.includes('[11]')));
  assert.equal(textOf(list), 'Oui [11][22] et.');
  assert.deepEqual(list.at(-1), { done: true });
});

test('flux vide, fait de blancs, coupé ou en erreur : jamais de {done}', async () => {
  const last = async (s) => (await events(new Response(answerStream(s, SOURCES)))).at(-1);
  assert.deepEqual(await last(sseStream('')), { error: 'empty' });
  assert.deepEqual(await last(sseStream('  \n ')), { error: 'empty' });
  assert.deepEqual(await last(sseStream('Bonjour à tous', { breakAt: 1 })), { error: 'model' });
  const bad = new Response('data: {"errors":[{"message":"x"}]}\n\n').body;
  assert.deepEqual(await last(bad), { error: 'model' });
});

test('vrai flux de Gemma 4 : {done} seulement si la réponse est allée au bout', async () => {
  const read = (raw) => events(new Response(answerStream(new Response(raw).body, SOURCES)));
  const complete = await read(gemma('stop'));
  assert.equal(textOf(complete), 'La pom');
  assert.deepEqual(complete.at(-1), { done: true });

  const cut = {
    'plafond de tokens atteint': gemma('length'),
    'fermé juste avant [DONE]': gemma('stop').replace('data: [DONE]\n\n', ''),
    'fermé en plein texte': gemma('stop').split('\n\n').slice(0, 3).join('\n\n'),
  };
  for (const [name, raw] of Object.entries(cut)) {
    const list = await read(raw);
    assert.equal(textOf(list), 'La pom', name);
    assert.deepEqual(list.at(-1), { error: 'model' }, name);
    assert.ok(!list.some((e) => e.done), name);
  }
});

test('modèle simulé : même forme de fin que le vrai flux', async () => {
  const shape = (raw) => raw.trim().split('\n\n').slice(-4).map((l) => {
    if (l === 'data: [DONE]') return l;
    const { choices, response, usage } = JSON.parse(l.slice(5));
    return { finish: choices?.map((c) => c.finish_reason), response, usage: Object.keys(usage ?? {}).filter((k) => /^(prompt|completion)_tokens$/.test(k)) };
  });
  assert.deepEqual(shape(await new Response(sseStream('Bonjour')).text()), shape(gemma('stop')));
});

test('erreur dans le même morceau que du texte : le texte sort, puis l’erreur, et rien de ce qui suit', async () => {
  const raw = 'data: {"response":"Début [11]."}\n\ndata: {"error":"x"}\n\ndata: {"response":"suite"}\n\ndata: [DONE]\n\n';
  const list = await events(new Response(answerStream(new Response(raw).body, SOURCES)));
  assert.equal(textOf(list), 'Début [11].');
  assert.deepEqual(list.at(-1), { error: 'model' });
});

/**
 * Flux natif de workerd, simulé : `readAtLeast` attend `least` octets, ou la fin. `arrivals` : [ms, texte].
 * L'horloge n'avance qu'à l'arrivée d'un morceau. Le vrai est vérifié dans workerd.test.js.
 */
function nativeStream(arrivals) {
  const s = { now: 0, asked: [], getReader: () => reader };
  const queue = arrivals.map(([at, text]) => ({ at, bytes: new TextEncoder().encode(text) }));
  const reader = {
    async readAtLeast(least, view) {
      s.asked.push(least);
      let size = 0;
      while (queue.length && (size < least || queue[0].at <= s.now) && size + queue[0].bytes.length <= view.length) {
        const { at, bytes } = queue.shift();
        s.now = Math.max(s.now, at);
        view.set(bytes, size);
        size += bytes.length;
      }
      return { value: view.subarray(0, size), done: !size };
    },
    cancel: async () => {},
  };
  return s;
}
/** Un token toutes les `gap` ms, avec la taille d'un vrai morceau de Gemma. */
const token = (content) => `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content } }], p: 'x'.repeat(390) })}\n\n`;
const tokens = (n, gap, from = 0) => Array.from({ length: n }, (_, i) => [from + i * gap, token(`t${i} `)]);
async function replay(arrivals) {
  const upstream = nativeStream(arrivals);
  const reader = answerStream(upstream, SOURCES, () => upstream.now).getReader();
  const sent = [];
  for (let r; !(r = await reader.read()).done; ) sent.push({ at: upstream.now, list: new TextDecoder().decode(r.value).trim().split('\n').map((l) => JSON.parse(l)) });
  return { sent, asked: upstream.asked, text: textOf(sent.flatMap((x) => x.list)), last: sent.at(-1).list.at(-1) };
}

test('flux natif : le premier texte part à son arrivée, les suivants par groupes d’environ 100 ms', async () => {
  for (const [gap, groups] of [[10, 40], [25, 80], [5, 40]]) {
    const role = [0, token('')];
    const n = 300;
    const { sent, text, last } = await replay([role, ...tokens(n, gap, 500), [500 + n * gap, 'data: [DONE]\n\n']]);
    assert.equal(sent[0].at, 500, 'premier texte jamais retenu');
    assert.equal(text, Array.from({ length: n }, (_, i) => `t${i} `).join('').trimEnd());
    assert.deepEqual(last, { done: true });
    assert.ok(sent.length <= groups, `${gap} ms : ${sent.length} envois`);
    const waits = sent.slice(1).map((x, i) => x.at - sent[i].at);
    assert.ok(Math.max(...waits) <= 125, `${gap} ms : jusqu’à ${Math.max(...waits)} ms sans texte`);
  }
});

test('flux natif : un modèle lent est relayé token par token, une rafale ne retient jamais plus d’une dizaine de tokens', async () => {
  const slow = await replay([[0, token('')], ...tokens(10, 200, 500), [2500, 'data: [DONE]\n\n']]);
  assert.equal(slow.sent.length, 11);
  const burst = await replay([...tokens(40, 0), ...tokens(20, 150, 100), [3200, 'data: [DONE]\n\n']]);
  assert.ok(Math.max(...burst.asked) <= 4096);
  assert.deepEqual(burst.last, { done: true });
});

test('le visiteur part : le modèle est arrêté', async () => {
  let cancelled = false;
  const upstream = new ReadableStream({
    pull: (c) => c.enqueue(new TextEncoder().encode('data: {"response":"mot "}\n')),
    cancel: () => { cancelled = true; },
  });
  const reader = answerStream(upstream, SOURCES).getReader();
  await reader.read();
  await reader.cancel();
  assert.ok(cancelled);
});
