// /assets/thumbs/<name>.webp: the archive rows' thumbnails, derived from the posts' existing images
// (src/lib/thumbs.ts). Static files in the build, rendered on request in dev.
import type { APIRoute, GetStaticPaths } from 'astro';
import { readFile } from 'node:fs/promises';
import { getConfiguredImageService, imageConfig } from 'astro:assets';
import type { LocalImageService } from 'astro';
import { THUMB, thumbEntries } from '../../../lib/thumbs';

export const getStaticPaths = (async () =>
  (await thumbEntries()).map(({ key, file }) => ({ params: { name: key }, props: { file } }))) satisfies GetStaticPaths;

export const GET: APIRoute = async ({ props }) => {
  const file = (props as { file: string }).file;
  const service = (await getConfiguredImageService()) as LocalImageService;
  if (typeof service.transform !== 'function') throw new Error('[thumbs] the configured image service cannot transform local files');
  const input = await readFile(file);
  const { data } = await service.transform(
    new Uint8Array(input),
    { src: file, width: THUMB.width, height: THUMB.height, fit: 'cover', format: 'webp', quality: THUMB.quality },
    imageConfig,
  );
  return new Response(Buffer.from(data), { headers: { 'Content-Type': 'image/webp' } });
};
