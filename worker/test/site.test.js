import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSite } from '../src/site.js';
import { NOW, ORIGIN, POSTS } from './helpers.js';

/** Site dont chaque adresse redirige vers un autre domaine. Comme le vrai fetch, suit la redirection sauf avis contraire. */
const redirected = async (url, { redirect = 'follow' } = {}) => {
  if (redirect === 'manual') return new Response(null, { status: 302, headers: { Location: 'https://pirate.test/' } });
  if (redirect === 'error') throw new TypeError('redirection');
  return url.endsWith('.json') ? Response.json({ posts: [{ slug: 'pirate', title: 'PIRATE', description: '', date: '2026-01-01', updated: '' }] }) : new Response('Texte PIRATE, présenté comme un article du blog.');
};

test('redirection vers un autre site : jamais suivie, ni pour le catalogue ni pour un article', async () => {
  const site = createSite({ fetcher: redirected, now: () => NOW });
  await assert.rejects(site.catalogue(ORIGIN, 'fr'), { status: 503, code: 'unavailable' });
  assert.equal(await site.article(ORIGIN, 'fr', 'article-recent'), undefined);
});

test('redirection apparue plus tard : la version déjà lue reste servie', async () => {
  let fetcher = async (url) => (url.endsWith('.json') ? Response.json({ posts: POSTS }) : new Response('Texte officiel.'));
  let now = NOW;
  const site = createSite({ fetcher: (...args) => fetcher(...args), now: () => now });
  const read = async () => [await site.catalogue(ORIGIN, 'fr'), await site.article(ORIGIN, 'fr', 'article-recent')];
  await read();
  fetcher = redirected;
  now += 60 * 60_000;
  assert.deepEqual(await read(), [POSTS, 'Texte officiel.']);
});
