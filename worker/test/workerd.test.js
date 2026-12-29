// Lecture groupée du modèle sur le vrai workerd : `readAtLeast` n'existe pas dans Node.
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { textOf } from './helpers.js';

const TOKENS = 60;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const token = (content) => `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content } }], p: 'x'.repeat(390) })}\n\n`;
const expected = (n) => Array.from({ length: n }, (_, i) => `t${i}.`).join('');

let left; // appelé quand le Worker ferme la connexion au modèle
const model = http.createServer(async (req, res) => {
  req.resume();
  res.on('close', () => left?.());
  res.write(token(''));
  for (let i = 0; i < TOKENS && !res.destroyed; i++) {
    res.write(token(`t${i}.`));
    await wait(10);
    if (req.url === '/perdu' && i === 30) return res.destroy();
  }
  res.end(req.url === '/sans-fin' ? '' : 'data: [DONE]\n\n');
});

let mf;
let url;
before(async () => {
  await new Promise((r) => model.listen(0, '127.0.0.1', r));
  const { outputFiles } = await build({
    stdin: {
      contents: `import { answerStream } from './answer.js';
        export default { async fetch(request) {
          const { pathname } = new URL(request.url);
          let { body } = await fetch('http://127.0.0.1:${model.address().port}' + pathname);
          if (pathname === '/js') {
            const reader = body.getReader();
            body = new ReadableStream({ async pull(c) { const { value, done } = await reader.read(); if (done) c.close(); else c.enqueue(value); } });
          }
          return new Response(answerStream(body, []));
        } };`,
      resolveDir: fileURLToPath(new URL('../src', import.meta.url)),
    },
    bundle: true,
    format: 'esm',
    write: false,
  });
  mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: outputFiles[0].text, compatibilityDate: '2026-12-01' }));
  url = await mf.ready;
});
after(async () => {
  await mf?.dispose();
  model.close();
});

/** Événements reçus, groupés par envoi du Worker. */
async function read(path) {
  const sent = [];
  const decoder = new TextDecoder();
  for await (const part of (await fetch(new URL(path, url))).body) sent.push(decoder.decode(part).trim().split('\n').map((l) => JSON.parse(l)));
  return { sent, text: textOf(sent.flat()), last: sent.at(-1).at(-1) };
}

test('workerd : tout le texte, le premier token seul, les suivants groupés', async () => {
  const { sent, text, last } = await read('/');
  assert.equal(text, expected(TOKENS));
  assert.deepEqual(last, { done: true });
  assert.equal(textOf(sent[0]), 't0.');
  assert.ok(sent.length < TOKENS / 2, `${sent.length} envois pour ${TOKENS} tokens`);
});

test('workerd : un flux qui n’est pas natif passe aussi, morceau par morceau', async () => {
  const { text, last } = await read('/js');
  assert.equal(text, expected(TOKENS));
  assert.deepEqual(last, { done: true });
});

test('workerd : flux coupé, avec ou sans fermeture propre, toujours signalé', async () => {
  const closed = await read('/sans-fin');
  assert.equal(closed.text, expected(TOKENS));
  assert.deepEqual(closed.last, { error: 'model' });

  const lost = await read('/perdu');
  assert.deepEqual(lost.last, { error: 'model' });
  assert.ok(expected(31).startsWith(lost.text));
  const missing = 31 - lost.text.split('.').length + 1;
  assert.ok(missing <= 10, `${missing} tokens perdus avec la connexion`);
});

test('workerd : le visiteur part pendant une lecture groupée, le modèle est arrêté', async () => {
  const stopped = new Promise((r) => (left = r));
  const start = performance.now();
  const reader = (await fetch(url)).body.getReader();
  await reader.read();
  await reader.cancel();
  await stopped;
  assert.ok(performance.now() - start < TOKENS * 10 * 0.7, 'arrêté avant la fin de la réponse');
});
