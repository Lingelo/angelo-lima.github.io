// Rendu Markdown minimal, nœud par nœud : jamais d'innerHTML avec du texte du modèle.
import { safeUrl, type Source } from './client';

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

function inline(parent: HTMLElement, text: string, sources: Source[], refLabel: string) {
  // Le code d'abord : ce qu'il contient n'est ni du gras ni une citation.
  for (const part of text.split(/(`[^`]+`|\*\*[^*]+\*\*|\*[^*\s][^*]*\*|\[\d+\])/)) {
    let m: RegExpMatchArray | null;
    if ((m = part.match(/^`(.+)`$/))) parent.append(el('code', '', m[1]));
    else if ((m = part.match(/^\*\*(.+)\*\*$/))) {
      const b = el('strong');
      inline(b, m[1], sources, refLabel);
      parent.append(b);
    } else if ((m = part.match(/^\*([^*]+)\*$/))) parent.append(el('em', '', m[1]));
    else if ((m = part.match(/^\[(\d+)\]$/))) {
      const i = sources.findIndex((s) => s.id === Number(m![1]));
      if (i < 0 || !safeUrl(sources[i].url)) continue;
      const a = el('a', 'ask-ref', String(i + 1));
      a.href = sources[i].url;
      a.title = sources[i].title;
      a.setAttribute('aria-label', `${refLabel} ${i + 1} : ${sources[i].title}`);
      parent.append(a);
    } else if (part) parent.append(part);
  }
}

export function renderText(node: HTMLElement, text: string, sources: Source[], refLabel: string) {
  node.replaceChildren();
  let list: HTMLUListElement | undefined;
  let pre: HTMLElement | undefined;
  for (const raw of text.split('\n')) {
    // Gras pas encore refermé, en cours d'écriture ou dans une réponse coupée : on n'affiche pas les étoiles.
    const line = !pre && raw.split('**').length % 2 === 0 ? raw.replace(/\*\*(?=(?:(?!\*\*).)*$)/, '') : raw;
    if (/^\s*```/.test(line)) {
      if (pre) pre = undefined;
      else {
        const box = el('pre');
        pre = el('code');
        box.append(pre);
        node.append(box);
      }
      list = undefined;
      continue;
    }
    if (pre) {
      pre.append(`${line}\n`);
      continue;
    }
    const item = line.match(/^\s*(?:[-*]|\d+\.)\s+(.*)/);
    if (item) {
      if (!list) node.append((list = el('ul')));
      const li = el('li');
      inline(li, item[1], sources, refLabel);
      list.append(li);
    } else {
      list = undefined;
      if (!line.trim()) continue;
      const p = el('p');
      inline(p, line.replace(/^#{1,6}\s+/, ''), sources, refLabel);
      node.append(p);
    }
  }
}

export function renderSources(sources: Source[], title: string, locale: string): HTMLElement {
  const box = el('div', 'ask-src');
  if (title) box.append(el('span', '', title));
  const ol = el('ol');
  for (const s of sources) {
    if (!safeUrl(s.url)) continue;
    const li = el('li');
    const a = el('a', '', s.title);
    a.href = s.url;
    li.append(a);
    if (s.date) li.append(el('small', '', new Date(s.date).toLocaleDateString(locale, { month: 'short', year: 'numeric', timeZone: 'UTC' })));
    ol.append(li);
  }
  box.append(ol);
  return box;
}
