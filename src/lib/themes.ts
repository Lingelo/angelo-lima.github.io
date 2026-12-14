import { tagUrl, type Lang } from '../site';
import { getTagGroups } from './tags';
import { TAG_META } from './tag-meta';

/**
 * The blog's main themes for the home page, computed from the tags actually used.
 *
 * Some tags exist under a French and an English label (EN posts use both "IA" and "AI",
 * "Développement" and "Development"). Showing both would draw two nodes for one theme, and
 * merging them would show a count that no tag page lists. So each pair keeps the one label
 * with the most posts in that language (ties go to the label that has curated tag metadata);
 * the count shown is exactly what its linked tag page lists.
 */
const SAME_THEME: string[][] = [
  ['IA', 'AI'],
  ['Développement', 'Development'],
  ['Sécurité', 'Security'],
  ['Personnel', 'Personal'],
];

export interface Theme {
  tag: string;
  slug: string;
  count: number;
  url: string;
  subtitle: string; // curated tag subtitle (tag-meta.ts), '' when the tag has none
}

export async function getThemes(lang: Lang, { min = 4, max = 7 } = {}): Promise<Theme[]> {
  const groups = await getTagGroups(lang);
  const hasMeta = (slug: string) => `${lang}:${slug}` in TAG_META;

  const best = new Map<string, (typeof groups)[number]>();
  for (const g of groups) {
    const family = SAME_THEME.find((f) => f.includes(g.tag));
    const key = family ? family[0] : g.tag;
    const cur = best.get(key);
    const better =
      !cur ||
      g.posts.length > cur.posts.length ||
      (g.posts.length === cur.posts.length && hasMeta(g.slug) && !hasMeta(cur.slug));
    if (better) best.set(key, g);
  }

  return [...best.values()]
    .filter((g) => g.posts.length >= min)
    .sort((a, b) => b.posts.length - a.posts.length || a.tag.localeCompare(b.tag))
    .slice(0, max)
    .map((g) => ({
      tag: g.tag,
      slug: g.slug,
      count: g.posts.length,
      url: tagUrl(lang, g.tag),
      subtitle: TAG_META[`${lang}:${g.slug}`]?.subtitle ?? '',
    }));
}
