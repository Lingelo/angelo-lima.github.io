import assert from 'node:assert/strict';
import { test } from 'node:test';
import { askWorker } from './client.ts';

const BODY = { question: 'Q ?', lang: 'fr', history: [], articles: [], token: 'jeton' };

test('signal déjà annulé : la question ne part pas', async (t) => {
  const sent = t.mock.method(globalThis, 'fetch', async () => new Response('{"d":"Oui"}\n{"done":true}\n'));
  const events = [];
  await assert.rejects(askWorker('https://worker.test/', BODY, AbortSignal.abort(), (text) => events.push(text)), { code: 'down' });
  assert.deepEqual([sent.mock.callCount(), events], [0, []]);

  const answer = await askWorker('https://worker.test/', BODY, new AbortController().signal, () => {});
  assert.deepEqual([sent.mock.callCount(), answer.text], [1, 'Oui']);
});
