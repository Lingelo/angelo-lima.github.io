// Lecture du site publié : catalogue et articles. Seule source des textes montrés au modèle.
import { articleBody } from '../../src/lib/assistant/search.mjs';
import { Refusal } from './input.js';

const CATALOGUE_TTL = 5 * 60_000;
const ARTICLE_TTL = 10 * 60_000;
const MAX_ENTRIES = 60;
const MAX_CHARS = 60_000; // le plus long article en fait 39 000

export function createSite({ fetcher, now = Date.now }) {
  // On garde des valeurs, jamais des promesses : un Worker ne peut pas attendre l'entrée-sortie d'une autre requête.
  const memory = new Map();

  async function load(url, ttl, read) {
    const hit = memory.get(url);
    if (hit && now() - hit.at < ttl) return hit.value;
    try {
      const r = await fetcher(url, { redirect: 'manual', signal: AbortSignal.timeout(5000), cf: { cacheTtl: 300, cacheEverything: true } });
      if (r.status !== 200) throw new Error(String(r.status));
      const value = read(await r.text());
      memory.delete(url);
      memory.set(url, { at: now(), value });
      if (memory.size > MAX_ENTRIES) memory.delete(memory.keys().next().value);
      return value;
    } catch {
      return hit?.value; // site indisponible : la version précédente vaut mieux que rien
    }
  }

  return {
    /** @returns {Promise<{ slug: string, title: string, description: string, date: string, updated: string }[]>} */
    async catalogue(origin, lang) {
      const posts = await load(`${origin}/assets/assistant/catalogue-${lang}.json`, CATALOGUE_TTL, (text) => {
        const list = JSON.parse(text).posts;
        if (!Array.isArray(list) || !list.length) throw new Error('catalogue vide');
        return list;
      });
      if (!posts) throw new Refusal(503, 'unavailable');
      return posts;
    },
    /** Texte d'un article dont le slug vient du catalogue, ou undefined. */
    article: (origin, lang, slug) =>
      load(`${origin}/${lang}/${encodeURIComponent(slug)}.md`, ARTICLE_TTL, (text) => articleBody(text).slice(0, MAX_CHARS)),
  };
}
