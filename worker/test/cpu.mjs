// CPU du Worker par question, avec les vrais articles : node test/cpu.mjs [requêtes par mesure]
// Il faut le site d'essai : npm run build:essai, à la racine.
//
// Méthode : le vrai code tourne dans workerd, sans la couche de `wrangler dev`. Le site, le modèle et Turnstile
// sont servis par ce processus-ci, donc hors mesure. Le temps CPU de workerd est lu dans /proc (Linux) :
// performance.now() n'avance pas pendant un calcul dans un Worker. La mesure compte aussi le serveur HTTP, le
// réseau et SQLite de workerd : les témoins, sans code du Worker, donnent cette part.
import { readFileSync, readdirSync } from 'node:fs';
import http from 'node:http';
import { cpus } from 'node:os';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { articleBody } from '../../src/lib/assistant/search.mjs';
import { AnswerFilter, SseReader } from '../src/answer.js';
import { buildMessages, modelInput, numberSources } from '../src/prompt.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const DIST = `${ROOT}.astro/essai`;
const total = Number(process.argv[2] ?? 40);
const TEXT = 'Angelo écrit que **ce point** compte [11, 22], avec `code[0]` et un exemple daté. '.repeat(15);
const pieces = TEXT.match(/[\s\S]{1,4}/g).slice(0, 300); // 300 tokens : la plus longue réponse du banc
let tokens = pieces.length;

const stub = http.createServer(async (req, res) => {
  const path = decodeURIComponent(req.url);
  req.resume();
  if (path === '/siteverify') return res.end('{"success":true}');
  if (path !== '/model') {
    try {
      return res.end(readFileSync(DIST + path));
    } catch {
      return res.writeHead(404).end();
    }
  }
  // Un envoi par token, comme un vrai modèle : le découpage le plus coûteux pour le Worker.
  for (const content of pieces.slice(0, tokens)) {
    res.write(`data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', choices: [{ index: 0, delta: { content }, finish_reason: null }] })}\n\n`);
    await new Promise((r) => setTimeout(r, 10)); // 100 tokens par seconde
  }
  res.end('data: [DONE]\n\n');
});
await new Promise((r) => stub.listen(4599, '127.0.0.1', r));

// esbuild et miniflare viennent avec wrangler.
const bundle = await build({ entryPoints: [`${ROOT}worker/dev/cpu.js`], bundle: true, format: 'esm', external: ['cloudflare:*'], write: false });
const mf = new Miniflare(
  convertV4MiniflareOptions({
    port: 8788,
    modules: true,
    script: bundle.outputFiles[0].text,
    compatibilityDate: '2026-12-01',
    durableObjects: { QUOTA: { className: 'Quota', useSQLite: true } },
    ratelimits: { BURST: { namespace_id: '1', simple: { limit: 1_000_000, period: 60 } } },
    bindings: {
      ENVIRONMENT: 'development',
      TURNSTILE_SECRET: '1x0000000000000000000000000000000AA',
      SITE_ORIGIN: 'http://127.0.0.1:4599',
      ALLOWED_ORIGINS: 'https://angelo-lima.fr',
      QUESTIONS_PER_DAY: '900000',
    },
  }),
);
const url = await mf.ready;

const cpu = () => {
  let ms = 0;
  for (const pid of readdirSync('/proc').filter((d) => /^\d+$/.test(d))) {
    try {
      const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
      const f = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
      if (stat.includes('(workerd)') && Number(f[1]) === process.pid) ms += (Number(f[11]) + Number(f[12])) * 10;
    } catch {
      // processus terminé entre-temps
    }
  }
  return ms;
};

const { posts } = JSON.parse(readFileSync(`${DIST}/assets/assistant/catalogue-fr.json`, 'utf8'));
const sizes = posts.map(({ slug }) => ({ slug, size: readFileSync(`${DIST}/fr/${slug}.md`).length }));
const pick = (list) => list.map(({ slug }) => ({ slug, parts: [1, 5, 9] }));
const longest = pick([...sizes].sort((a, b) => b.size - a.size).slice(0, 6));
const rotating = (i) => pick(Array.from({ length: 6 }, (_, n) => sizes[(i * 6 + n) % sizes.length])); // jamais en mémoire

let run = 0;
async function measure(label, bodyOf, { expected = 200, path = '/' } = {}) {
  run++;
  const before = cpu();
  let next = 0;
  const one = async () => {
    const i = next++;
    if (i >= total) return;
    const r = await fetch(new URL(path, url), {
      method: 'POST',
      headers: { Origin: 'https://angelo-lima.fr', 'Content-Type': 'application/json', 'CF-Connecting-IP': `10.${run}.${i >> 8}.${i & 255}` },
      body: JSON.stringify({ lang: 'fr', token: 'x', question: 'Quel est le sujet ?', articles: [], ...bodyOf(i) }),
    });
    const text = await r.text();
    const complete = path === '/temoin' || expected !== 200 || text.endsWith('{"done":true}\n');
    if (r.status !== expected || !complete) throw new Error(`${label} : ${r.status} ${text.slice(-200)}`);
    return one();
  };
  await Promise.all(Array.from({ length: 10 }, one)); // 10 à la fois
  const each = (cpu() - before) / total;
  console.log(`${each.toFixed(1).padStart(6)} ms  ${label}`);
}

/** Le JavaScript du Worker seul, dans le même moteur (V8) : catalogue, articles, consigne, flux lu token par token. */
function codeOnly() {
  const catalogue = readFileSync(`${DIST}/assets/assistant/catalogue-fr.json`, 'utf8');
  const texts = longest.map(({ slug, parts }) => ({ slug, parts, md: readFileSync(`${DIST}/fr/${slug}.md`, 'utf8') }));
  const chunks = pieces.map((content) => new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content } }] })}\n\n`));
  const once = () => {
    const start = performance.now();
    const list = JSON.parse(catalogue).posts;
    const articles = texts.map(({ slug, parts, md }) => {
      const i = list.findIndex((p) => p.slug === slug);
      return { id: i + 1, title: list[i].title, date: list[i].date, body: articleBody(md), parts };
    });
    const messages = buildMessages({ posts: list, articles, question: 'Quel est le sujet ?', history: [], lang: 'fr', today: '2026-12-28' });
    JSON.stringify(modelInput(messages));
    const sse = new SseReader();
    const filter = new AnswerFilter(numberSources(list, 'fr'));
    for (const c of chunks) JSON.stringify({ d: filter.push(sse.push(c)).text });
    return performance.now() - start;
  };
  const first = once();
  const rest = Array.from({ length: 200 }, once).sort((a, b) => a - b);
  console.log(`JavaScript du Worker seul : ${first.toFixed(1)} ms la première fois (code pas encore compilé), puis ${rest[100].toFixed(1)} ms (médiane), ${rest[190].toFixed(1)} ms (95e centile)`);
}

const full = () => ({ articles: longest });
console.log(`${cpus()[0].model}, ${total} requêtes par ligne, temps CPU de workerd par requête`);
try {
  codeOnly();
  await measure('échauffement', full);
  await measure('requête refusée (400)', () => ({ question: '' }), { expected: 400 });
  await measure('témoin : 300 tokens relayés sans être lus', full, { path: '/temoin' });
  await measure('question, 300 tokens, 6 articles les plus longs en mémoire', full);
  tokens = 1;
  await measure('témoin : 1 token', full, { path: '/temoin' });
  await measure('question, 1 token, 6 articles les plus longs en mémoire', full);
  await measure('question, 1 token, 6 articles à relire', (i) => ({ articles: rotating(i) }));
} finally {
  await mf.dispose();
  stub.close();
}
