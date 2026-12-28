import assert from 'node:assert/strict';
import { test } from 'node:test';
import { restAi } from '../eval/rest.mjs';
import { gemma } from './helpers.js';

const RATES = { input: 10_000, output: 20_000 };
const input = { messages: [{ role: 'user', content: 'x'.repeat(3200) }], max_completion_tokens: 500 }; // 1 000 tokens : 20 neurones au pire
const body = (usage) => `data: {"choices":[{"delta":{"content":"oui"}}]}\n\ndata: {"choices":[],"usage":${JSON.stringify(usage)}}\n\ndata: [DONE]\n\n`;
const make = (text, cap, calls = []) => restAi({ account: 'a', token: 't', cap, rates: RATES, fetcher: async (url) => (calls.push(url), new Response(text)) });

test('banc : la consommation annoncée remplace le pire cas, le flux passe intact', async () => {
  const text = body({ prompt_tokens: 100, completion_tokens: 50 });
  const ai = make(text, 100);
  assert.equal(await new Response(await ai.run('m', input)).text(), text);
  assert.equal(ai.used, 2);
  assert.equal(ai.estimated, 0);
});

test('banc : vrai flux de Gemma 4, consommation exacte et coupure signalée', async () => {
  const read = async (text) => {
    const ai = make(text, 100);
    await new Response(await ai.run('m', input)).text();
    return ai;
  };
  const complete = await read(gemma('stop'));
  assert.deepEqual([complete.used.toFixed(2), complete.estimated, complete.cut], ['0.51', 0, '']); // 21 et 15 tokens
  const long = await read(gemma('length'));
  assert.deepEqual([long.used.toFixed(2), long.estimated], ['0.37', 0]); // 21 et 8 tokens
  assert.match(long.cut, /plafond de tokens/);
  assert.match((await read(gemma('stop').replace('data: [DONE]\n\n', ''))).cut, /sans \[DONE\]/);

  // Une coupure ne déteint pas sur la question suivante.
  const texts = [gemma('length'), gemma('stop')];
  const ai = restAi({ account: 'a', token: 't', cap: 100, rates: RATES, fetcher: async () => new Response(texts.shift()) });
  for (let i = 0; i < 2; i++) await new Response(await ai.run('m', input)).text();
  assert.equal(ai.cut, '');
});

test('banc : sans consommation annoncée, le pire cas compte et le plafond arrête avant l’appel', async () => {
  const calls = [];
  const ai = make(body(null), 45, calls);
  for (let i = 0; i < 2; i++) await new Response(await ai.run('m', input)).text();
  await assert.rejects(ai.run('m', input), /plafond/);
  assert.equal(calls.length, 2);
  assert.equal(ai.used, 40);
  assert.ok(ai.stopped);
});
