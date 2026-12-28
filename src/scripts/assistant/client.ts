// Échange avec le Worker, et recherche locale (qui sert aussi de secours quand il ne répond pas).
import { createSearch, retrieve } from '../../lib/assistant/search.mjs';
import { ABOUT } from '../../lib/assistant/about.mjs';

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

/** Seules les adresses internes connues deviennent des liens, y compris relues de sessionStorage. */
export const safeUrl = (url: unknown): url is string =>
  typeof url === 'string' && /^\/(?:(?:fr|en)\/[^/?#\\\s]+|aboutme|en\/aboutme)\/$/.test(url);

type Found = ReturnType<typeof retrieve>;
let index: Promise<ReturnType<typeof createSearch>> | undefined;

export async function findArticles(url: string, question: string, previous: string): Promise<Found> {
  index ??= fetch(url).then(async (r) => {
    if (!r.ok) throw new Error(String(r.status));
    return createSearch(await r.json());
  });
  index.catch(() => (index = undefined)); // un échec n'est pas gardé en mémoire
  return retrieve(await index, question, previous);
}

/** Articles à montrer en secours. « Qui est Angelo ? » mène à la page À propos. */
export function fallbackSources(found: Found, question: string, lang: Lang): Source[] {
  const about = ABOUT[lang];
  const list = found.slice(0, 5).map(({ doc }) => ({ url: `/${lang}/${encodeURIComponent(doc.slug)}/`, title: doc.title, date: doc.date }));
  if (/\b(angelo|lima|auteur|author)\b/i.test(question)) list.unshift({ url: about.url, title: about.title, date: '' });
  return list.slice(0, 5).map((s, i) => ({ ...s, id: i + 1 }));
}

const codeOf = (code: unknown): Failure =>
  code === 'burst' || code === 'visitor_quota' || code === 'site_quota' || code === 'bot' ? code : 'down';

export async function askWorker(
  url: string,
  body: { question: string; lang: Lang; history: { role: string; text: string }[]; articles: { slug: string; parts: number[] }[]; token: string },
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
      for (const line of lines) {
        if (!line) continue;
        const e = JSON.parse(line);
        if (e.error) throw new AssistantError(text ? 'cut' : 'down');
        if (e.s && safeUrl(e.s.url)) sources.push(e.s);
        if (e.d) text += e.d;
        if (e.done) finished = true;
      }
      onEvent(text, sources);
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
