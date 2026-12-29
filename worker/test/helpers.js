import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createHandler } from '../src/handler.js';
import { QuotaStore } from '../src/quota.js';
import { fakeAi } from '../dev/fake-model.js';

export const NOW = Date.parse('2026-12-28T10:00:00Z');
export const ORIGIN = 'https://angelo-lima.fr';

/**
 * Vrai flux de Gemma 4 sur Workers AI, relevé le 28/12/2026 : réponse terminée (`stop`) ou arrêtée par le plafond
 * de tokens (`length`). Des morceaux de texte manquent au milieu, le reste est intact.
 */
export const gemma = (end) => readFileSync(new URL(`gemma-${end}.txt`, import.meta.url), 'utf8').trim().split('\n').join('\n\n') + '\n\n';

/** ctx.storage d'un Durable Object SQLite, sur node:sqlite. */
export function fakeStorage() {
  const db = new DatabaseSync(':memory:');
  return {
    alarm: null,
    setAlarm(t) { this.alarm = t; },
    sql: { exec: (q, ...args) => { const rows = db.prepare(q).all(...args); return { toArray: () => rows }; } },
  };
}

export const POSTS = [
  { slug: 'article-recent', title: 'Article récent', description: 'Le plus récent', date: '2026-12-05', updated: '' },
  { slug: 'modèles-ouverts', title: 'Modèles ouverts', description: 'Slug accentué', date: '2026-10-01', updated: '2026-11-02' },
  { slug: 'article-ancien', title: 'Article ancien', description: 'Le plus ancien', date: '2024-12-24', updated: '' },
];
export const article = (slug) =>
  `---\ntitle: "${slug}"\nurl: "x"\n---\n\n# ${slug}\n\nIntroduction de ${slug}, assez longue pour compter comme une section.\n\n## Détails\n\nTexte officiel de ${slug}, publié sur le site et relu par le Worker.\n`;

/** Un Worker complet sans réseau. `calls` garde les adresses lues et ce que reçoit le modèle. */
export function setup({ env = {}, site = {}, verify = {}, burst = true, ai } = {}) {
  const calls = { urls: [], model: [], verify: [], burst: [] };
  const clock = { now: NOW };
  const store = new QuotaStore({ storage: fakeStorage(), now: () => clock.now });
  const fetcher = async (url, init) => {
    calls.urls.push(url);
    if (url.includes('siteverify')) {
      calls.verify.push(JSON.parse(init.body));
      if (verify === 'panne') throw new Error('réseau');
      return Response.json({ success: true, hostname: 'angelo-lima.fr', action: 'assistant', ...verify });
    }
    if (site.down) return new Response('non', { status: 500 });
    if (url.endsWith('/catalogue-fr.json') || url.endsWith('/catalogue-en.json')) return Response.json({ posts: site.posts ?? POSTS });
    const slug = decodeURIComponent(url.split('/').at(-1).replace(/\.md$/, ''));
    return (site.posts ?? POSTS).some((p) => p.slug === slug) && !site.articlesDown && site.missing !== slug ? new Response(article(slug)) : new Response('404', { status: 404 });
  };
  const fullEnv = {
    SITE_ORIGIN: ORIGIN,
    ALLOWED_ORIGINS: 'https://angelo-lima.fr,https://www.angelo-lima.fr',
    MODEL: 'faux',
    TURNSTILE_SECRET: '0x4AAAAAAA-vrai-secret',
    AI: ai ?? fakeAi({ onCall: (model, input) => calls.model.push(input) }),
    BURST: { limit: async ({ key }) => { calls.burst.push(key); return { success: burst }; } },
    QUOTA: { idFromName: (n) => n, get: () => store },
    ...env,
  };
  const handle = createHandler({ fetcher, now: () => clock.now });
  const ask = (body = {}, { origin = ORIGIN, ip = '203.0.113.7', method = 'POST', raw } = {}) =>
    handle(
      new Request('https://worker.test/', {
        method,
        headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': ip },
        body: method === 'POST' ? (raw ?? JSON.stringify({ question: 'Une question ?', lang: 'fr', token: 'jeton', articles: [{ slug: 'article-recent', parts: [0] }], ...body })) : undefined,
      }),
      fullEnv,
    );
  return { ask, calls, clock, store, env: fullEnv };
}

export const events = async (response) => (await response.text()).trim().split('\n').map((l) => JSON.parse(l));
export const textOf = (list) => list.map((e) => e.d ?? '').join('');
