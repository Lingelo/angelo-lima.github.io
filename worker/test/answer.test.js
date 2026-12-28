import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerStream, AnswerFilter, SseReader } from '../src/answer.js';
import { sseStream } from '../dev/fake-model.js';
import { events, textOf } from './helpers.js';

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
