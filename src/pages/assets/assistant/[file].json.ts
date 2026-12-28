import type { APIContext } from 'astro';
import type { Lang } from '../../../site';
import { catalogueJson, searchIndexJson } from '../../../lib/assistant/build';

// /assets/assistant/search-<lang>.json    : index de recherche, chargé à la première question
// /assets/assistant/catalogue-<lang>.json : liste des articles, lue par le Worker
export const getStaticPaths = () =>
  (['fr', 'en'] as const).flatMap((lang) => [
    { params: { file: `search-${lang}` }, props: { lang, make: 'search' } },
    { params: { file: `catalogue-${lang}` }, props: { lang, make: 'catalogue' } },
  ]);

export async function GET({ props }: APIContext) {
  const { lang, make } = props as { lang: Lang; make: 'search' | 'catalogue' };
  return new Response(await (make === 'search' ? searchIndexJson(lang) : catalogueJson(lang)), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}
