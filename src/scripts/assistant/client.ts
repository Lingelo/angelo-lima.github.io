// Échange avec le Worker, et recherche locale (qui sert aussi de secours quand il ne répond pas).
import { createSearch, retrieve } from '../../lib/assistant/search.mjs';
import { ABOUT } from '../../lib/assistant/about.mjs';
import type { Texts } from './texts';

export type Lang = 'fr' | 'en';
export interface Source {
  id: number;
  url: string;
  title: string;
  date: string;
}
export interface Message {
  role: 'user' | 'bot';
  text: string;
  sources?: Source[];
  /** Phrase affichée au-dessus des articles trouvés quand l'assistant n'a pas pu répondre. */
  notice?: string;
}
export type Failure = 'burst' | 'visitor_quota' | 'site_quota' | 'bot' | 'down' | 'cut';
export class AssistantError extends Error {
  readonly code: Failure;
  constructor(code: Failure) {
    super(code);
    this.code = code;
  }
}

const SILENCE = 30_000; // sans nouvelle du Worker pendant ce temps, on passe au secours
const INDEX_PATIENCE = 10_000; // l'index fait 474 Ko : il passe même à 400 kbit/s, sans compression

/** Seules les adresses internes connues deviennent des liens, y compris relues de sessionStorage. */
export const safeUrl = (url: unknown): url is string =>
  typeof url === 'string' && /^\/(?:(?:fr|en)\/[^/?#\\\s]+|aboutme|en\/aboutme)\/$/.test(url);

type Found = ReturnType<typeof retrieve>;
let index: Promise<ReturnType<typeof createSearch>> | undefined;

function loadIndex(url: string) {
  // Le délai couvre aussi la lecture du corps. Sans index, la question part quand même (voir panel.ts).
  index ??= fetch(url, { signal: AbortSignal.timeout(INDEX_PATIENCE) }).then(async (r) => {
    if (!r.ok) throw new Error(String(r.status));
    return createSearch(await r.json());
  });
  index.catch(() => (index = undefined)); // un échec n'est pas gardé en mémoire
  return index;
}

export async function findArticles(url: string, question: string, previous: string): Promise<Found> {
  return retrieve(await loadIndex(url), question, previous);
}

export async function findSections(url: string, slug: string, question: string, previous: string): Promise<number[]> {
  return bestSections(await loadIndex(url), slug, question, previous);
}

/** Les 3 meilleures sections d'un article donné, même si d'autres articles répondent mieux. */
export function bestSections(search: ReturnType<typeof createSearch>, slug: string, question: string, previous: string): number[] {
  const inside = (q: string) => search(q, { k: Infinity }).filter((p) => p.doc.slug === slug).map((p) => p.part);
  return [...new Set([...inside(question), ...(previous ? inside(`${previous} ${question}`) : [])])].slice(0, 3);
}

/**
 * Articles envoyés au Worker, du plus au moins pertinent. L'article affiché passe devant, même absent des
 * résultats ou sans recherche : sans numéro de section, le Worker en lit le début. Deux autres suffisent alors :
 * « combien ça coûte ? » ramènerait sinon des extraits de tous les articles qui parlent de prix.
 */
export function articlesToSend(found: Found = [], slug = '', parts: number[] = []): { slug: string; parts: number[] }[] {
  const list = found.map((f) => ({ slug: f.doc.slug, parts: f.parts }));
  return slug ? [{ slug, parts }, ...list.filter((a) => a.slug !== slug).slice(0, 2)] : list.slice(0, 8);
}

export interface ArticleFields {
  articles: { slug: string; parts: number[] }[];
  /** Slug de l'article affiché. Un ancien Worker l'ignore. */
  reading?: string;
}

/** Ce que la requête dit des articles. Partagé avec le banc d'essai (worker/eval), pour qu'il suive le vrai chemin. */
export function articleFields(found: Found | undefined, slug: string, parts: number[]): ArticleFields {
  const articles = articlesToSend(found, slug, parts);
  return slug ? { articles, reading: slug } : { articles };
}

/** Articles à montrer en secours. « Qui est Angelo ? » mène à la page À propos. */
export function fallbackSources(found: Found, question: string, lang: Lang): Source[] {
  const about = ABOUT[lang];
  const list = found.slice(0, 5).map(({ doc }) => ({ url: `/${lang}/${encodeURIComponent(doc.slug)}/`, title: doc.title, date: doc.date }));
  if (/\b(angelo|lima|auteur|author)\b/i.test(question)) list.unshift({ url: about.url, title: about.title, date: '' });
  return list.slice(0, 5).map((s, i) => ({ ...s, id: i + 1 }));
}

/** Réponse affichée quand l'assistant n'a pas répondu, ou pas jusqu'au bout. `found` manque si la recherche a échoué. */
export function fallbackAnswer(
  t: Pick<Texts, 'failures' | 'found' | 'notFound' | 'noSearch'>,
  { code, found, question, lang, partial, partialSources }: { code: Failure; found?: Found; question: string; lang: Lang; partial: string; partialSources: Source[] },
): Message {
  const closest = found ? fallbackSources(found, question, lang) : [];
  const sources = closest.length ? closest : partialSources;
  // Seules restent les sources déjà citées : dire qu'aucun article n'a été trouvé les contredirait.
  const outcome = closest.length ? t.found : sources.length ? '' : found ? t.notFound : t.noSearch;
  // Les numéros cités dans une réponse coupée ne correspondent pas à la liste de secours.
  const text = code === 'cut' ? partial.replace(/\s*\[\d+\]/g, '').trim() : '';
  return { role: 'bot', text, sources, notice: `${t.failures[code]} ${outcome}`.trim() };
}

const codeOf = (code: unknown): Failure =>
  code === 'burst' || code === 'visitor_quota' || code === 'site_quota' || code === 'bot' ? code : 'down';

export async function askWorker(
  url: string,
  body: { question: string; lang: Lang; history: { role: string; text: string }[]; token: string } & ArticleFields,
  signal: AbortSignal,
  onEvent: (text: string, sources: Source[]) => void,
): Promise<{ text: string; sources: Source[] }> {
  if (signal.aborted) throw new AssistantError('down'); // annulée pendant la recherche : ne pas entamer le quota
  const own = new AbortController();
  const stop = () => own.abort();
  signal.addEventListener('abort', stop);
  let timer = setTimeout(stop, SILENCE);
  const alive = () => {
    clearTimeout(timer);
    timer = setTimeout(stop, SILENCE);
  };
  let text = '';
  const sources: Source[] = [];
  try {
    const r = await fetch(url, { method: 'POST', signal: own.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok || !r.body) throw new AssistantError(codeOf((await r.json().catch(() => ({}))).error));
    const reader = r.body.getReader();
    const decoder = new TextDecoder();
    let rest = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) throw new AssistantError('cut'); // jamais reçu {done}
      alive();
      rest += decoder.decode(value, { stream: true });
      const lines = rest.split('\n');
      rest = lines.pop()!;
      let finished = false;
      try {
        for (const line of lines) {
          if (!line) continue;
          const e = JSON.parse(line);
          if (e.error) throw new AssistantError(text ? 'cut' : 'down');
          if (e.s && safeUrl(e.s.url)) sources.push(e.s);
          if (e.d) text += e.d;
          if (e.done) finished = true;
        }
      } finally {
        onEvent(text, sources); // même en erreur : du texte a pu arriver dans le même morceau
      }
      if (finished) return { text: text.trim(), sources };
    }
  } catch (e) {
    if (e instanceof AssistantError) throw e;
    throw new AssistantError(text ? 'cut' : 'down');
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
    own.abort();
  }
}
