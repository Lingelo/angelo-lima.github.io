// Tout ce qui vient du navigateur est suspect : on borne, on garde les seuls champs connus.
export const LIMITS = {
  body: 24_000, // octets
  question: 400, // caractères
  history: 6, // messages
  historyUser: 400,
  historyBot: 600,
  articles: 8,
  parts: 3, // sections par article
  slug: 200,
  token: 2048, // longueur maximale d'un jeton Turnstile
};

/** Erreur prévue : son code part au navigateur, qui choisit la phrase à afficher. */
export class Refusal extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

/** Lit le corps sans jamais dépasser la limite, même sans Content-Length. */
export async function readBody(request, max = LIMITS.body) {
  if (Number(request.headers.get('Content-Length') ?? 0) > max) throw new Refusal(413, 'too_large');
  if (!request.body) throw new Refusal(400, 'invalid');
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  for await (const part of request.body) {
    size += part.byteLength;
    if (size > max) throw new Refusal(413, 'too_large');
    text += decoder.decode(part, { stream: true });
  }
  return text + decoder.decode();
}

export function parseInput(raw) {
  let b;
  try {
    b = JSON.parse(raw);
  } catch {
    throw new Refusal(400, 'invalid');
  }
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw new Refusal(400, 'invalid');
  const question = typeof b.question === 'string' ? b.question.trim() : '';
  if (!question || question.length > LIMITS.question) throw new Refusal(400, 'invalid');
  if (b.lang !== 'fr' && b.lang !== 'en') throw new Refusal(400, 'invalid');

  const history = (Array.isArray(b.history) ? b.history : [])
    .filter((m) => m && (m.role === 'user' || m.role === 'bot') && typeof m.text === 'string' && m.text.trim())
    .slice(-LIMITS.history)
    .map((m) => ({ role: m.role, text: m.text.slice(0, m.role === 'user' ? LIMITS.historyUser : LIMITS.historyBot) }));

  const isSlug = (s) => typeof s === 'string' && s !== '' && s.length <= LIMITS.slug;
  const seen = new Set();
  const articles = [];
  for (const a of Array.isArray(b.articles) ? b.articles : []) {
    if (articles.length >= LIMITS.articles) break;
    if (!isSlug(a?.slug) || seen.has(a.slug)) continue;
    seen.add(a.slug);
    const parts = (Array.isArray(a.parts) ? a.parts : []).filter((n) => Number.isInteger(n) && n >= 0 && n < 1000);
    articles.push({ slug: a.slug, parts: [...new Set(parts)].slice(0, LIMITS.parts) });
  }

  const reading = isSlug(b.reading) ? b.reading : ''; // article affiché : facultatif, jamais une raison de refuser
  const token = typeof b.token === 'string' && b.token.length <= LIMITS.token ? b.token : '';
  return { question, lang: b.lang, history, articles, reading, token };
}

/** Entier positif ou nul lu dans la configuration, sinon la valeur par défaut. */
export function limitFrom(value, fallback) {
  return /^\d{1,6}$/.test(String(value ?? '').trim()) ? Number(value) : fallback;
}
