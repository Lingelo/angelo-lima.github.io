import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { getAllPublished, type Post } from './posts';

/**
 * Small thumbnails for the archive rows, derived at build time from each post's existing
 * thumbnail (or cover) in public/: no new source image, nothing added to public/.
 * The originals weigh up to 2.2 MB (PNG); a 96×64 row slot loaded them in full (11 MB on the
 * archive's first load). src/pages/assets/thumbs/[name].webp.ts renders each one through Astro's
 * configured image service (sharp), in dev on request and in the build as a static file.
 */
export const THUMB = { width: 192, height: 128, quality: 70 } as const; // 2× the 96×64 desktop slot

const PUBLIC = join(process.cwd(), 'public');

/** The source image of a post's thumbnail, as a public path ("/assets/img/x.png"), if any. */
export const thumbSource = (p: Post) => p.data.thumbnail ?? p.data.cover;

/** "/assets/img/a/b.png" → "a-b-png": unique per source file, safe as a route segment. */
const keyOf = (src: string) =>
  src
    .replace(/^\/assets\/img\//, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');

/** URL of the derived thumbnail, or undefined when the source file is missing (the row shows a placeholder). */
export function thumbUrl(src: string | undefined): string | undefined {
  if (!src || !src.startsWith('/') || !existsSync(join(PUBLIC, src))) return undefined;
  // `astro dev` matches a dynamic endpoint with trailingSlash: 'always' even when it ends in an
  // extension (only static routes are exempt), so the dev URL needs the slash. The build writes
  // the file itself, dist/assets/thumbs/<key>.webp.
  return `/assets/thumbs/${keyOf(src)}.webp${import.meta.env.DEV ? '/' : ''}`;
}

/** Every thumbnail to generate: one per distinct existing source among published posts. */
export async function thumbEntries(): Promise<{ key: string; file: string }[]> {
  const seen = new Map<string, string>();
  for (const p of await getAllPublished()) {
    const src = thumbSource(p);
    if (!thumbUrl(src)) continue;
    const key = keyOf(src!);
    const file = join(PUBLIC, src!);
    const other = seen.get(key);
    if (other && other !== file) throw new Error(`[thumbs] two sources map to "${key}": ${other} and ${file}`);
    seen.set(key, file);
  }
  return [...seen].map(([key, file]) => ({ key, file }));
}
