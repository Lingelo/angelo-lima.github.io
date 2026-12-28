// Recherche BM25 de l'assistant. Module partagé, sans dépendance :
// - le build s'en sert pour produire l'index (buildIndex) ;
// - le navigateur s'en sert pour chercher (createSearch, retrieve) ;
// - le Worker s'en sert pour redécouper un article (articleBody, chunk).
// Index et Worker doivent découper de la même façon : le client n'envoie que des numéros de sections.

/** @param {string} s */
const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const STOP = new Set(
  norm(
    `le la les un une des de du d l et ou en au aux a à est sont c ce ça ces cette que qui quoi quel quelle quels quelles dans sur pour par avec sans ne pas plus se sa son ses il elle on nous vous je tu me te mon ma mes ton ta tes y s n j qu t m comment pourquoi quand où fait faire dit être avoir as ai ont peut peux the an of to in is are and or for with on what how why does do did it this that you your his he she i me my about can`,
  ).split(/\s+/),
);

/** Racinisation légère : pluriels et quelques finales FR/EN. @param {string} w */
function stem(w) {
  if (w.length > 5) w = w.replace(/(ements?|ations?|ateurs?|euses?|eurs?|ments?|ings?|ees?|es|er|ez|ed)$/, '');
  if (w.length > 3) w = w.replace(/(aux|x|s|e)$/, '');
  return w;
}

/** @param {string} s @returns {string[]} */
export function tokens(s) {
  return (norm(s).match(/[a-z0-9]+(?:\.[0-9]+)*/g) ?? []).filter((w) => w.length > 1 && !STOP.has(w)).map(stem);
}

/** Corps d'un article à partir de sa version Markdown : sans métadonnées ni images. @param {string} md */
export function articleBody(md) {
  const end = md.startsWith('---\n') ? md.indexOf('\n---\n', 3) : -1;
  return (end < 0 ? md : md.slice(end + 5)).replace(/!\[[^\]]*\]\([^)]*\)/g, '').trim();
}

/**
 * Découpe un article en sections (titres ## et ###, puis environ 1 100 caractères).
 * @param {string} body
 * @returns {{ head: string, text: string }[]}
 */
export function chunk(body) {
  /** @type {{ head: string, text: string }[]} */
  const out = [];
  let head = '';
  /** @type {string[]} */
  let buf = [];
  let size = 0;
  let code = false;
  const flush = () => {
    const text = buf.join('\n').trim();
    if (text.length > 40) out.push({ head, text: text.slice(0, 2400) });
    buf = [];
    size = 0;
  };
  for (const line of body.split('\n')) {
    if (/^\s*```/.test(line)) code = !code;
    const h = !code && line.match(/^#{2,3}\s+(.*)/);
    if (h) {
      flush();
      head = h[1];
      continue;
    }
    if (!code && size > 1100 && !line.trim()) flush();
    buf.push(line);
    size += line.length;
  }
  flush();
  return out;
}

/**
 * @typedef {{ slug: string, title: string, date: string, tags?: string[], body: string }} SourceDoc
 * @typedef {{ slug: string, title: string, date: string }} IndexDoc
 * @typedef {object} SearchIndex
 * @property {IndexDoc[]} docs
 * @property {[doc: number, part: number, length: number][]} chunks
 * @property {Record<string, number[]>} terms  terme → [section, poids, section, poids…]
 * @typedef {{ doc: IndexDoc, part: number, score: number }} Passage
 */

/** @param {SourceDoc[]} sources @returns {SearchIndex} */
export function buildIndex(sources) {
  /** @type {SearchIndex['chunks']} */
  const chunks = [];
  /** @type {Map<string, number[]>} */
  const terms = new Map();
  sources.forEach((doc, d) => {
    chunk(doc.body).forEach((c, part) => {
      /** @type {Map<string, number>} */
      const tf = new Map();
      const add = (/** @type {string} */ s, /** @type {number} */ weight) =>
        tokens(s).forEach((t) => tf.set(t, (tf.get(t) ?? 0) + weight));
      add(c.text, 1);
      add(c.head, 2);
      add(doc.title, 2);
      add((doc.tags ?? []).join(' '), 1);
      let length = 0;
      for (const [t, n] of tf) {
        length += n;
        const list = terms.get(t);
        if (list) list.push(chunks.length, n);
        else terms.set(t, [chunks.length, n]);
      }
      chunks.push([d, part, length]);
    });
  });
  return {
    docs: sources.map(({ slug, title, date }) => ({ slug, title, date })),
    chunks,
    // Ordre stable : l'empreinte de l'index ne change que si le contenu change.
    terms: Object.fromEntries([...terms].sort(([a], [b]) => (a < b ? -1 : 1))),
  };
}

/** @param {SearchIndex} index */
export function createSearch(index) {
  const { docs, chunks } = index;
  const terms = new Map(Object.entries(index.terms));
  const average = chunks.reduce((sum, c) => sum + c[2], 0) / (chunks.length || 1);

  /** @param {string} query @param {{ k?: number, perDoc?: number, now?: number }} [options] @returns {Passage[]} */
  return function search(query, { k = 9, perDoc = 3, now = Date.now() } = {}) {
    /** @type {Map<number, number>} */
    const scores = new Map();
    for (const term of new Set(tokens(query))) {
      const list = terms.get(term);
      if (!list) continue;
      const df = list.length / 2;
      const idf = Math.log(1 + (chunks.length - df + 0.5) / (df + 0.5));
      for (let i = 0; i < list.length; i += 2) {
        const f = list[i + 1];
        const length = chunks[list[i]][2];
        const gain = (idf * (f * 2.2)) / (f + 1.2 * (0.25 + (0.75 * length) / average));
        scores.set(list[i], (scores.get(list[i]) ?? 0) + gain);
      }
    }
    const ranked = [...scores].map(([id, score]) => {
      const doc = docs[chunks[id][0]];
      // Léger bonus de fraîcheur, sur deux ans.
      const fresh = doc.date ? 0.15 * Math.max(0, 1 - (now - Date.parse(doc.date)) / 63e9) : 0;
      return { id, doc, part: chunks[id][1], score: score * (1 + fresh) };
    });
    ranked.sort((a, b) => b.score - a.score || a.id - b.id);
    /** @type {Map<IndexDoc, number>} */
    const used = new Map();
    /** @type {Passage[]} */
    const out = [];
    for (const { doc, part, score } of ranked) {
      const n = used.get(doc) ?? 0;
      if (n >= perDoc) continue;
      used.set(doc, n + 1);
      out.push({ doc, part, score });
      if (out.length >= k) break;
    }
    return out;
  };
}

/**
 * Articles à envoyer pour une question, du plus au moins pertinent.
 * Une question de suivi (« et en local ? ») hérite des mots de la question précédente.
 * @param {ReturnType<typeof createSearch>} search
 * @param {string} question
 * @param {string} [previous] question précédente du visiteur
 * @param {number} [now]
 * @returns {{ doc: IndexDoc, parts: number[] }[]}
 */
export function retrieve(search, question, previous = '', now = Date.now()) {
  let passages = search(question, { k: previous ? 6 : 9, now });
  if (previous) {
    const seen = new Set(passages.map((p) => `${p.doc.slug}#${p.part}`));
    const more = search(`${previous} ${question}`, { k: 6, now }).filter((p) => !seen.has(`${p.doc.slug}#${p.part}`));
    passages = [...passages, ...more].slice(0, 10);
  }
  /** @type {Map<IndexDoc, { score: number, parts: number[] }>} */
  const byDoc = new Map();
  for (const p of passages) {
    const entry = byDoc.get(p.doc) ?? { score: 0, parts: [] };
    entry.score += p.score;
    entry.parts.push(p.part);
    byDoc.set(p.doc, entry);
  }
  return [...byDoc].sort((a, b) => b[1].score - a[1].score).map(([doc, { parts }]) => ({ doc, parts }));
}
