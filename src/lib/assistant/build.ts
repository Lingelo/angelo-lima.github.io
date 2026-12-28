// Fichiers que l'assistant lit : l'index de recherche (navigateur) et le catalogue (Worker).
// Produits à partir de getPosts(), donc des seuls articles publiés.
import { createHash } from 'node:crypto';
import type { Lang } from '../../site';
import { getPosts, isoDate, type Post } from '../posts';
import { postMarkdown } from '../markdown';
import { articleBody, buildIndex } from './search.mjs';

const day = (d: Date) => isoDate(d).slice(0, 10);

/** Tous les articles, du plus récent au plus ancien : leur rang est leur numéro de citation. */
export async function catalogueJson(lang: Lang): Promise<string> {
  const posts = (await getPosts(lang)).map((p) => ({
    slug: p.data.slug,
    title: p.data.title,
    description: p.data.description ?? p.data.subtitle ?? '',
    date: day(p.data.date),
    updated: p.data.lastUpdated ? day(p.data.lastUpdated) : '',
  }));
  return JSON.stringify({ posts });
}

const source = (p: Post) => ({
  slug: p.data.slug,
  title: p.data.title,
  date: day(p.data.date),
  tags: p.data.tags,
  // Même texte que /<lang>/<slug>.md, que le Worker redécoupe : les numéros de sections doivent coïncider.
  body: articleBody(postMarkdown(p)),
});

const cache = new Map<Lang, Promise<string>>();

export function searchIndexJson(lang: Lang): Promise<string> {
  const build = async () => JSON.stringify(buildIndex((await getPosts(lang)).map(source)));
  if (import.meta.env.DEV) return build();
  if (!cache.has(lang)) cache.set(lang, build());
  return cache.get(lang)!;
}

/**
 * Adresse de l'index avec l'empreinte de son contenu. Le navigateur garde les fichiers dans son
 * cache HTTP : sans empreinte, un article qui vient de paraître pourrait manquer à la recherche.
 */
export async function searchIndexUrl(lang: Lang): Promise<string> {
  const hash = createHash('sha256').update(await searchIndexJson(lang)).digest('hex').slice(0, 10);
  // `astro dev` exige la barre finale sur une route dynamique (voir src/lib/thumbs.ts).
  return `/assets/assistant/search-${lang}.json${import.meta.env.DEV ? '/' : ''}?v=${hash}`;
}
