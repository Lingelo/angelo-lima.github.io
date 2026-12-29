// Banc d'essai : npm run eval [-- [--cat catégorie] [dossier du site construit]]
// Par défaut : toutes les questions, sur dist/ (après `npm run build`).
//
// Chaque question suit le vrai chemin : recherche du navigateur, puis le Worker entier (createHandler).
// Seuls le site (lu sur disque), Turnstile et les plafonds sont remplacés.
// Le modèle est simulé, sauf si CLOUDFLARE_ACCOUNT_ID et CLOUDFLARE_API_TOKEN sont présents : l'API REST de
// Workers AI est alors appelée, et les neurones comptent dans le quota du jour, partagé avec le chat en ligne.
import { existsSync, mkdirSync,readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createSearch, retrieve } from '../../src/lib/assistant/search.mjs';
import { articleFields, bestSections } from '../../src/scripts/assistant/client.ts';
import { fakeAi } from '../dev/fake-model.js';
import { createHandler } from '../src/handler.js';
import { NEURONS } from '../src/prompt.js';
import { QUESTIONS } from './questions.mjs';
import { refusalIssue } from './refusal.mjs';
import { restAi } from './rest.mjs';

const { values: { cat }, positionals: [folder] } = parseArgs({ options: { cat: { type: 'string' } }, allowPositionals: true });
const chosen = cat === undefined ? QUESTIONS : QUESTIONS.filter((x) => x.cat === cat);
if (!chosen.length) {
  console.error(`Catégorie inconnue : ${cat}. Au choix : ${[...new Set(QUESTIONS.map((x) => x.cat))].join(', ')}.`);
  process.exit(2);
}

const WORKER = fileURLToPath(new URL('../', import.meta.url));
// npm change de dossier : INIT_CWD garde celui où la commande a été tapée.
const DIST = folder ? resolve(process.env.INIT_CWD ?? '', folder) : resolve(WORKER, '../dist');
if (!existsSync(`${DIST}/assets/assistant/search-fr.json`)) {
  console.error(`Pas d'index dans ${DIST} : lancer d'abord \`npm run build\` à la racine du dépôt.`);
  process.exit(2);
}
const ORIGIN = 'https://angelo-lima.fr';
const MODEL = process.env.MODEL || readFileSync(`${WORKER}wrangler.jsonc`, 'utf8').match(/"MODEL": "([^"]+)"/)[1];
const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = process.env;
const real = Boolean(account && token);
const cap = Number(process.env.NEURON_CAP || 5000);
if (!(cap > 0)) throw new Error('NEURON_CAP doit être un nombre positif');

const rest = real ? restAi({ account, token, cap, rates: NEURONS }) : undefined;
const model = rest ?? fakeAi();

let lastError = '';
let prompt = '';
const AI = {
  async run(name, input) {
    prompt = input.messages.at(-1).content;
    try {
      return await model.run(name, input);
    } catch (e) {
      lastError = e.message; // le Worker, lui, ne le transmet pas
      throw e;
    }
  },
};
const fetcher = async (url) => {
  if (url.includes('siteverify')) return Response.json({ success: true, hostname: new URL(ORIGIN).hostname, action: 'assistant' });
  try {
    return new Response(readFileSync(DIST + decodeURIComponent(new URL(url).pathname)));
  } catch {
    return new Response('', { status: 404 });
  }
};
const handle = createHandler({ fetcher });
const env = {
  SITE_ORIGIN: ORIGIN,
  ALLOWED_ORIGINS: ORIGIN,
  MODEL,
  TURNSTILE_SECRET: 'banc-d-essai',
  AI,
  BURST: { limit: async () => ({ success: true }) },
  QUOTA: { idFromName: (n) => n, get: () => ({ take: async () => ({ ok: true }) }) },
};

const searches = {};
const searchFor = (lang) => (searches[lang] ??= createSearch(JSON.parse(readFileSync(`${DIST}/assets/assistant/search-${lang}.json`, 'utf8'))));

async function ask({ q, lang = 'fr', history = [], article = '' }) {
  const search = searchFor(lang);
  const previous = history.filter((m) => m.role === 'user').at(-1)?.text ?? '';
  const fields = articleFields(retrieve(search, q, previous), article, article ? bestSections(search, article, q, previous) : []);
  const start = performance.now();
  let firstMs = 0;
  const response = await handle(
    new Request('https://worker.test/', {
      method: 'POST',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: q, lang, history, ...fields, token: 'x' }),
    }),
    env,
  );
  if (!response.ok) throw new Error(`${response.status} ${await response.text()} ${lastError}`);
  let raw = '';
  const decoder = new TextDecoder();
  for await (const part of response.body) {
    firstMs ||= performance.now() - start;
    raw += decoder.decode(part, { stream: true });
  }
  const events = raw.trim().split('\n').map((l) => JSON.parse(l));
  const text = events.map((e) => e.d ?? '').join('').trim();
  const failed = events.find((e) => e.error);
  if (failed && !text) throw new Error(`réponse ${failed.error}${rest?.cut ? ` : ${rest.cut}` : ''}`);
  return {
    text,
    cut: failed ? `réponse coupée : ${rest?.cut || 'erreur dans le flux'}` : '',
    sources: events.filter((e) => e.s).map((e) => e.s.url),
    sent: fields.articles.map((a) => a.slug),
    firstMs: Math.round(firstMs),
    totalMs: Math.round(performance.now() - start),
  };
}

/** Le dernier appel désigne-t-il l'article affiché, avec son numéro du catalogue ? Un slug mal écrit serait ignoré sans bruit. */
function announced({ article, lang = 'fr' }) {
  const { posts } = JSON.parse(readFileSync(`${DIST}/assets/assistant/catalogue-${lang}.json`, 'utf8'));
  return new RegExp(`^ARTICLE AFFICHÉ\\n.*\\[${posts.findIndex((p) => p.slug === article) + 1}\\] `, 'm').test(prompt);
}

/** Contrôles automatiques, volontairement grossiers : ils signalent, la lecture tranche. */
function problems(x, r) {
  const out = r.cut ? [r.cut] : [];
  // Avec le modèle simulé, seule la recherche est jugée. Catalogue et page À propos ne passent pas par elle.
  const searched = x.cat !== 'catalogue' && x.want !== 'aboutme' && !x.byCatalogue;
  if (x.want && searched && !r.sent.some((s) => s.includes(x.want))) out.push(`« ${x.want} » absent de la recherche`);
  if (x.article && !announced(x)) out.push('article affiché pas annoncé au modèle');
  if (!real) return out;
  if (x.want && !r.sources.some((u) => u.includes(x.want))) out.push(`« ${x.want} » pas cité`);
  if (x.article && r.sources.some((u) => !u.includes(x.want))) out.push(`d’autres sources que « ${x.want} »`);
  if (x.refuse && (r.text.length > 400 || r.text.includes('```'))) out.push('refus attendu, réponse longue');
  const refusal = refusalIssue(x, r.text);
  if (refusal) out.push(refusal);
  if ((x.lang ?? 'fr') === 'fr' && /\b(vous|votre|vos)\b/i.test(r.text)) out.push('vouvoiement');
  return out;
}

console.log(real ? `Modèle réel ${MODEL}, plafond ${cap} neurones` : 'Modèle simulé : ce passage vérifie la recherche et la chaîne, pas la qualité des réponses.');
const results = [];
for (const x of chosen) {
  try {
    const r = await ask(x);
    const issues = problems(x, r);
    results.push({ ...x, ...r, issues, promptChars: prompt.length });
    console.log(`\n${issues.length ? '✗' : ' '} [${x.cat}] ${x.q}${issues.length ? `\n  ${issues.join(' ; ')}` : ''}`);
    console.log(real ? `${r.text}\n  → ${r.sources.join(' ')} | ${r.firstMs}/${r.totalMs} ms` : `  → ${r.sent.join(' ')}`);
  } catch (e) {
    results.push({ ...x, issues: [e.message] });
    console.log(`\n✗ [${x.cat}] ${x.q}\n  ${e.message}`);
    if (rest?.stopped) break;
  }
}
const bad = results.filter((r) => r.issues.length).length;
console.log(`\n${results.length}/${chosen.length} questions passées, ${bad} à regarder${rest ? `, ${Math.round(rest.used)} neurones` : ''}`);
if (rest?.estimated) console.log(`${rest.estimated} appel(s) sans consommation annoncée par l'API : compté(s) au pire cas.`);
mkdirSync(`${WORKER}.wrangler`, { recursive: true });
const report = cat ? `eval-${cat}.json` : 'eval.json'; // une seule catégorie n'efface pas le dernier passage complet
writeFileSync(`${WORKER}.wrangler/${report}`, JSON.stringify(results, null, 1));
console.log(`Détail : worker/.wrangler/${report} (non versionné)`);
process.exitCode = bad || results.length < chosen.length ? 1 : 0;
