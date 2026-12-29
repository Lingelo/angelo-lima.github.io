// CPU du Worker par question, à froid et ensuite : node test/cpu.mjs [autre copie du dépôt, à comparer] [ms entre deux tokens]
// Linux seulement. Il faut le site d'essai : npm run build:essai, à la racine. Environ une minute.
//
// 1. Étapes : le JavaScript seul, dans Node (même moteur, V8). Dit ce que coûte le code, pas son exécution par workerd.
// 2. Requêtes : le vrai code dans workerd, avec un morceau réseau par token, de la taille de ceux de Gemma. Le temps vient de
//    /proc, pour le fil principal de workerd : performance.now() n'avance pas pendant un calcul dans un Worker. Il compte
//    aussi le réseau et SQLite, que Cloudflare ne facture sans doute pas ainsi. Le témoin, qui lit le même flux sans
//    JavaScript, donne cette part pour le flux.
// Comparer deux versions sur la même machine. Seules les métriques de Cloudflare donnent le chiffre à opposer aux 10 ms.
import { readFileSync, readdirSync } from 'node:fs';
import http from 'node:http';
import { cpus } from 'node:os';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { articleBody, chunk } from '../../src/lib/assistant/search.mjs';
import { AnswerFilter, SseReader } from '../src/answer.js';
import { parseInput } from '../src/input.js';
import { buildMessages, modelInput, numberSources } from '../src/prompt.js';
import { visitorId } from '../src/visitor.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const DIST = `${ROOT}.astro/essai`;
const [other, gap = 10] = process.argv.slice(2);
const ROUNDS = 4; // instances neuves par version
const EACH = 3; // questions par instance : la première est à froid
const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];

const TEXT = 'Angelo écrit que **ce point** compte [11, 22], avec `code[0]` et un exemple daté. '.repeat(12);
const event = (content, i) =>
  `data: ${JSON.stringify({
    id: '862eb2c592b44e3e8fffeaeca922ad17', object: 'chat.completion.chunk', created: 1798470051, model: '@cf/google/gemma-4-26b-a4b-it-external',
    choices: [{ index: 0, delta: { reasoning_content: null, content }, logprobs: null, finish_reason: null, matched_stop: null }],
    usage: { prompt_tokens: 0, completion_tokens: 1, total_tokens: 1, prompt_tokens_details: { cached_tokens: 0 }, neurons: 0.027272727340459824 },
    p: 'x'.repeat(5 + ((i * 7) % 45)),
  })}\n\n`;
const stream = [...TEXT.match(/[\s\S]{1,4}/g).slice(0, 225).map(event), 'data: [DONE]\n\n'];

const { posts } = JSON.parse(readFileSync(`${DIST}/assets/assistant/catalogue-fr.json`, 'utf8'));
/** Six articles à la fois, jamais les mêmes d'une question à l'autre. */
const question = (i) =>
  JSON.stringify({
    lang: 'fr', token: 'x', question: 'Quel est le sujet ?', history: [],
    articles: Array.from({ length: 6 }, (_, n) => ({ slug: posts[(i * 6 + n) % posts.length].slug, parts: [1, 5, 9] })),
  });

async function steps() {
  const catalogue = readFileSync(`${DIST}/assets/assistant/catalogue-fr.json`, 'utf8');
  const md = new Map(posts.map(({ slug }) => [slug, readFileSync(`${DIST}/fr/${slug}.md`, 'utf8')]));
  const bytes = stream.map((s) => new TextEncoder().encode(s));
  const visitor = new Request('https://worker.test/', { headers: { 'CF-Connecting-IP': '203.0.113.7' } });
  const times = {};
  for (let i = 0; i < 200; i++) {
    const raw = question(i);
    let t = performance.now();
    const step = (name, value) => {
      (times[name] ??= []).push(performance.now() - t);
      t = performance.now();
      return value;
    };
    const input = step('requête', parseInput(raw));
    // La première fois, Node charge son module de chiffrement : workerd n'a pas ce coût.
    step('empreinte du visiteur', await visitorId({ TURNSTILE_SECRET: 'mesure' }, visitor, 0));
    const list = step('catalogue', JSON.parse(catalogue).posts);
    const articles = step('lecture des articles', input.articles.map(({ slug, parts }) => {
      const n = list.findIndex((p) => p.slug === slug);
      return { id: n + 1, title: list[n].title, date: list[n].date, body: articleBody(md.get(slug)), parts };
    }));
    step('découpage (refait dans la consigne)', articles.forEach((a) => chunk(a.body)));
    const messages = buildMessages({ posts: list, articles, question: input.question, history: [], lang: 'fr', today: '2026-12-29' });
    step('consigne', JSON.stringify(modelInput(messages)));
    const sse = new SseReader();
    const texts = step('flux : JSON', bytes.map((b) => sse.push(b)));
    const filter = new AnswerFilter(numberSources(list, 'fr'));
    const parts = step('flux : citations', texts.map((x) => filter.push(x)));
    step('flux : réécriture', parts.map((p) => new TextEncoder().encode(JSON.stringify({ d: p.text }))));
  }
  console.log('\nÉtapes, JavaScript seul, un morceau par token (ms)     1re fois    médiane');
  for (const [name, l] of Object.entries(times)) console.log(`  ${name.padEnd(50)}${l[0].toFixed(2).padStart(10)}${median(l).toFixed(2).padStart(11)}`);
}

const workerd = () =>
  readdirSync('/proc').filter((d) => /^\d+$/.test(d)).find((pid) => {
    try {
      const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
      return stat.includes('(workerd)') && Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]) === process.pid;
    } catch {
      return false; // processus terminé entre-temps
    }
  });
let pid;
const cpu = () => Number(readFileSync(`/proc/${pid}/task/${pid}/schedstat`, 'utf8').split(' ')[0]) / 1e6;

let asked; // CPU au moment où le modèle est appelé : sépare la préparation du flux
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
  asked = cpu();
  res.socket.setNoDelay(true);
  for (const e of stream) {
    res.write(e);
    await new Promise((r) => setTimeout(r, Number(gap)));
  }
  res.end();
});

const bundle = async (root) => (await build({ entryPoints: [`${root}/worker/dev/cpu.js`], bundle: true, format: 'esm', external: ['cloudflare:*'], write: false })).outputFiles[0].text;

async function instance(script, path) {
  // esbuild et miniflare viennent avec wrangler.
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script,
      compatibilityDate: '2026-12-01',
      durableObjects: { QUOTA: { className: 'Quota', useSQLite: true } },
      ratelimits: { BURST: { namespace_id: '1', simple: { limit: 1_000_000, period: 60 } } },
      bindings: {
        ENVIRONMENT: 'development',
        TURNSTILE_SECRET: '1x0000000000000000000000000000000AA',
        SITE_ORIGIN: 'http://127.0.0.1:4599',
        ALLOWED_ORIGINS: 'https://angelo-lima.fr',
      },
    }),
  );
  try {
    const url = await mf.ready;
    pid = workerd();
    const rows = [];
    for (let i = 0; i < EACH; i++) {
      const before = cpu();
      const r = await fetch(new URL(path, url), {
        method: 'POST',
        headers: { Origin: 'https://angelo-lima.fr', 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.7' },
        body: question(i),
        signal: AbortSignal.timeout(30_000),
      });
      let sent = 0;
      let text = '';
      const decoder = new TextDecoder();
      for await (const part of r.body) {
        sent++;
        text += decoder.decode(part, { stream: true });
      }
      if (!text.endsWith('{"done":true}\n')) throw new Error(`${r.status} ${text.slice(-200)}`);
      rows.push({ cold: i === 0, prep: asked - before, flux: cpu() - asked, sent });
    }
    return rows;
  } finally {
    await mf.dispose();
  }
}

console.log(`${cpus()[0].model}, ${stream.length - 1} tokens, un toutes les ${gap} ms`);
await steps();
await new Promise((r) => stub.listen(4599, '127.0.0.1', r));
try {
  const here = await bundle(ROOT);
  const versions = { 'témoin (flux lu sans JavaScript)': [here, '/temoin'], ...(other && { [other]: [await bundle(other), '/'] }), 'ce dépôt': [here, '/'] };
  const rows = {};
  // En alternance : une machine qui ralentit pénalise toutes les versions.
  for (let n = 0; n < ROUNDS; n++) for (const [name, v] of Object.entries(versions)) (rows[name] ??= []).push(...(await instance(...v)));
  console.log('\nRequêtes dans workerd, médianes (ms)            préparation       flux     envois');
  for (const cold of [true, false]) {
    for (const [name, l] of Object.entries(rows)) {
      const of = (key) => median(l.filter((r) => r.cold === cold).map((r) => r[key]));
      const prep = name.startsWith('témoin') ? '-' : of('prep').toFixed(1); // il appelle le modèle directement
      console.log(`  ${(cold ? '1re question, ' : 'suivantes, ') + name}`.padEnd(48) + prep.padStart(11) + of('flux').toFixed(1).padStart(11) + String(of('sent')).padStart(11));
    }
  }
} finally {
  stub.close();
}
