import { tagUrl, type Lang } from '../site';
import { getPosts, type Post } from './posts';
import { getTagGroups } from './tags';

/** The archive page (/tags/, /en/tags/): every published post, grouped by year, plus its tags. */
export interface ArchiveYear {
  year: number;
  posts: Post[]; // newest first
}
export interface ArchiveTag {
  tag: string; // raw label, also the legacy anchor id (/tags/#IA)
  slug: string;
  url: string; // the existing tag page (/tag/<slug>/), the no-JS target of the pill
  count: number; // posts carrying exactly this label = what the filter shows = what the tag page lists
}
export interface Archive {
  total: number;
  firstYear: number | undefined;
  years: ArchiveYear[]; // newest first
  tags: ArchiveTag[]; // most used first, then alphabetical
}

/** Year of publication, in UTC like formatDate(), so a post never sits under another year than its date. */
export const postYear = (p: Post) => p.data.date.getUTCFullYear();

/** Distinct, trimmed, non-empty tag labels of a post, in frontmatter order. */
export const postTags = (p: Post) => [...new Set(p.data.tags.map((t) => t.trim()).filter(Boolean))];

export async function getArchive(lang: Lang): Promise<Archive> {
  const posts = await getPosts(lang); // published only, newest first
  const years: ArchiveYear[] = [];
  for (const p of posts) {
    const y = postYear(p);
    const last = years[years.length - 1];
    if (last && last.year === y) last.posts.push(p);
    else years.push({ year: y, posts: [p] });
  }
  const locale = lang === 'en' ? 'en' : 'fr';
  const tags = (await getTagGroups(lang))
    .map((g) => ({ tag: g.tag, slug: g.slug, url: tagUrl(lang, g.tag), count: g.posts.length }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, locale));
  return { total: posts.length, firstYear: years.at(-1)?.year, years, tags };
}
