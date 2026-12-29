// POST / : une question, une réponse au fil de l'eau (NDJSON).
import { answerStream } from './answer.js';
import { limitFrom, parseInput, readBody, Refusal } from './input.js';
import { buildMessages, modelInput, numberSources } from './prompt.js';
import { createSite } from './site.js';
import { allowedOrigins, checkTurnstile, turnstileSecret, visitorId } from './visitor.js';

const isQuotaError = (e) => Number(e?.internalCode ?? e?.code) === 3036 || /\b3036\b|daily free allocation/i.test(String(e?.message ?? e));

/** @param {{ fetcher?: typeof fetch, now?: () => number }} [options] remplacés dans les tests */
export function createHandler({ fetcher = (...args) => fetch(...args), now = Date.now } = {}) {
  const site = createSite({ fetcher, now });

  async function answer(request, env) {
    turnstileSecret(env); // configuration incomplète : inutile d'aller plus loin
    const input = parseInput(await readBody(request));
    const visitor = await visitorId(env, request, now());

    if (!(await env.BURST.limit({ key: visitor })).success) throw new Refusal(429, 'burst');
    await checkTurnstile(env, input.token, fetcher);

    const posts = await site.catalogue(env.SITE_ORIGIN, input.lang);
    const rank = new Map(posts.map((p, i) => [p.slug, i]));
    const wanted = input.articles.filter((a) => rank.has(a.slug)); // slug inconnu : ignoré
    const articles = (
      await Promise.all(
        wanted.map(async ({ slug, parts }) => {
          const i = rank.get(slug);
          const body = await site.article(env.SITE_ORIGIN, input.lang, slug);
          return body && { slug, id: i + 1, title: posts[i].title, date: posts[i].date, body, parts };
        }),
      )
    ).filter(Boolean);
    if (wanted.length && !articles.length) throw new Refusal(503, 'unavailable');

    // Cherché parmi les textes lus : sans le sien, le modèle dirait à tort n'avoir rien trouvé dans l'article affiché.
    const reading = articles.find((a) => a.slug === input.reading);

    const today = new Date(now()).toISOString().slice(0, 10);
    const messages = buildMessages({ posts, articles, reading, question: input.question, history: input.history, lang: input.lang, today });

    // On compte avant d'appeler le modèle, et on ne rend jamais une question : un échec ne doit pas ouvrir une boucle gratuite.
    const quota = await env.QUOTA.get(env.QUOTA.idFromName('site')).take(visitor, {
      perVisitor: limitFrom(env.QUESTIONS_PER_VISITOR_PER_DAY, 15),
      total: limitFrom(env.QUESTIONS_PER_DAY, 60),
    });
    if (!quota.ok) throw new Refusal(429, quota.reason);

    let stream;
    try {
      stream = await env.AI.run(env.MODEL, modelInput(messages));
    } catch (e) {
      throw isQuotaError(e) ? new Refusal(429, 'site_quota') : new Refusal(502, 'model');
    }
    if (!(stream instanceof ReadableStream)) throw new Refusal(502, 'model');
    return new Response(answerStream(stream, numberSources(posts, input.lang)), {
      headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store, no-transform' },
    });
  }

  return async function handle(request, env) {
    const origin = request.headers.get('Origin') ?? '';
    // CORS n'arrête pas un script : les vraies protections sont Turnstile et les plafonds.
    if (!allowedOrigins(env).includes(origin)) return new Response(null, { status: 403 });
    const cors = { 'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'X-Content-Type-Options': 'nosniff' };
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: { ...cors, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' },
      });
    }
    let response;
    if (request.method !== 'POST') response = Response.json({ error: 'invalid' }, { status: 405 });
    else {
      try {
        response = await answer(request, env);
      } catch (e) {
        // Le code seulement : jamais la question ni le message d'origine.
        response = Response.json({ error: e instanceof Refusal ? e.code : 'unavailable' }, { status: e instanceof Refusal ? e.status : 500 });
      }
    }
    for (const [k, v] of Object.entries(cors)) response.headers.set(k, v);
    return response;
  };
}
