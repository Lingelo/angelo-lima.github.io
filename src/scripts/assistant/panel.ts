// Panneau de l'assistant. Chargé au premier clic sur le bouton (src/components/Assistant.astro).
import css from '../../styles/assistant.css?inline';
import { askWorker, AssistantError, fallbackSources, findArticles, type Lang, type Message, type Source } from './client';
import { el, renderSources, renderText } from './render';
import { TEXTS } from './texts';
import { Guard } from './turnstile';

export interface Options {
  button: HTMLButtonElement;
  url: string;
  siteKey: string;
  indexUrl: string;
}

const OPEN = 'ask-open';
const HISTORY = 6;
const mobile = matchMedia('(max-width: 640px)');

const store = {
  get(key: string): string {
    try {
      return sessionStorage.getItem(key) ?? '';
    } catch {
      return '';
    }
  },
  set(key: string, value: string) {
    try {
      sessionStorage.setItem(key, value);
    } catch {
      // stockage bloqué : la conversation vit le temps de la page
    }
  },
};

function readLog(key: string): Message[] {
  try {
    const list: unknown = JSON.parse(store.get(key));
    if (!Array.isArray(list)) return [];
    return list.filter((m) => (m?.role === 'user' || m?.role === 'bot') && typeof m.text === 'string');
  } catch {
    return [];
  }
}

function iconButton(cls: string, label: string, icon: string): HTMLButtonElement {
  const b = el('button', cls);
  b.type = 'button';
  b.title = label;
  b.setAttribute('aria-label', label);
  const i = el('i', `fas ${icon}`);
  i.setAttribute('aria-hidden', 'true');
  b.append(i);
  return b;
}

export function createPanel({ button, url, siteKey, indexUrl }: Options) {
  const lang: Lang = document.documentElement.lang === 'en' ? 'en' : 'fr';
  const t = TEXTS[lang];
  const KEY = `ask-${lang}`;
  let log = readLog(KEY);
  let offset = 0;
  let current: AbortController | undefined;
  let drawn = false;
  let scroll = 0;

  const style = el('style');
  style.textContent = css;
  document.head.append(style);

  const box = el('section', 'ask-box');
  box.id = 'ask-box';
  box.hidden = true;
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', t.title);
  const head = el('header', 'ask-head');
  const reset = iconButton('', t.reset, 'fa-rotate-left');
  const enlarge = iconButton('ask-big', t.enlarge, 'fa-up-right-and-down-left-from-center');
  const close = iconButton('', t.close, 'fa-xmark');
  head.append(el('strong', '', t.title), el('span', 'ask-tag', t.tag), el('span', 'ask-gap'), reset, enlarge, close);
  const body = el('div', 'ask-body');
  body.tabIndex = -1;
  // Le texte est redessiné à chaque morceau : seul ce message est lu, une fois la réponse complète.
  const status = el('p', 'ask-sr');
  status.setAttribute('role', 'status');
  const check = el('div', 'ask-check');
  const form = el('form', 'ask-form');
  const input = el('textarea');
  input.rows = 1;
  input.maxLength = 400;
  input.placeholder = t.placeholder;
  input.setAttribute('aria-label', t.placeholder);
  const send = iconButton('ask-send', t.send, 'fa-arrow-up');
  send.type = 'submit';
  form.append(input, send);
  box.append(head, body, status, check, form, el('p', 'ask-note', t.note));
  document.body.append(box);
  button.setAttribute('aria-controls', box.id);

  const guard = new Guard(check, siteKey, lang);
  const save = () => store.set(KEY, JSON.stringify(log.slice(-20)));
  const grow = () => {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 110)}px`;
  };

  function fill(node: HTMLElement, m: Message) {
    node.replaceChildren();
    const text = el('div', 'ask-txt');
    renderText(text, m.text, m.notice ? [] : (m.sources ?? []), t.source);
    if (m.text) node.append(text);
    if (m.notice) node.append(el('p', 'ask-notice', m.notice));
    if (m.sources?.length) node.append(renderSources(m.sources, m.notice ? '' : t.sources, t.locale));
    else if (m.notice) {
      const a = el('a', 'ask-all', t.archive.label);
      a.href = t.archive.url;
      node.append(a);
    }
  }
  function bubble(m: Message) {
    const node = el('div', `ask-msg ask-${m.role}`);
    if (m.role === 'user') node.textContent = m.text;
    else fill(node, m);
    body.append(node);
    return node;
  }
  function home() {
    const hello = el('div', 'ask-hello');
    const icon = el('i', 'fas fa-robot ask-bot-ico');
    icon.setAttribute('aria-hidden', 'true');
    hello.append(icon, el('p', '', t.hello));
    const ideas = el('ul', 'ask-ideas');
    for (let i = 0; i < 4; i++) {
      const question = t.ideas[(offset + i) % t.ideas.length];
      const b = el('button', '', question);
      b.type = 'button';
      b.onclick = () => submit(question);
      const li = el('li');
      li.append(b);
      ideas.append(li);
    }
    const more = el('button', 'ask-more', `⇄ ${t.more}`);
    more.type = 'button';
    more.onclick = () => {
      offset += 4;
      draw();
      body.querySelector<HTMLButtonElement>('.ask-more')?.focus();
    };
    body.append(hello, ideas, more);
  }
  function draw() {
    body.replaceChildren();
    reset.hidden = !log.length;
    if (log.length) log.forEach(bubble);
    else home();
    body.scrollTop = log.length ? body.scrollHeight : 0;
  }

  async function submit(raw: string) {
    const question = raw.trim().slice(0, 400);
    if (!question || current) return;
    const mine = (current = new AbortController());
    send.disabled = true;
    input.value = '';
    grow();

    const previous = log.filter((m) => m.role === 'user').at(-1)?.text ?? '';
    const history = log
      .filter((m) => m.role === 'user' || !m.notice)
      .slice(-HISTORY)
      .map(({ role, text }) => ({ role, text: text.replace(/\s*\[\d+\]/g, '').slice(0, 600) }));
    if (!log.length) body.replaceChildren();
    log.push({ role: 'user', text: question });
    save();
    reset.hidden = false;
    const asked = bubble(log.at(-1)!);
    const node = el('div', 'ask-msg ask-bot');
    const live = el('div', 'ask-txt ask-wait', t.thinking);
    node.append(live);
    body.append(node);
    // La question reste en haut : la réponse s'écrit dessous, sans faire défiler la lecture.
    body.scrollTop = asked.offsetTop - body.offsetTop - 12;
    if (!body.contains(document.activeElement) && document.activeElement !== input) body.focus({ preventScroll: true });
    status.textContent = t.thinking;

    const search = findArticles(indexUrl, question, previous).catch(() => undefined);
    let answer: Message;
    let partial = '';
    let partialSources: Source[] = [];
    try {
      // La recherche en panne n'empêche pas de demander : le Worker a le catalogue.
      const [found, token] = await Promise.all([
        search,
        guard.take(mine.signal).catch(() => {
          throw new AssistantError('bot');
        }),
      ]);
      const articles = (found ?? []).slice(0, 8).map(({ doc, parts }) => ({ slug: doc.slug, parts }));
      const result = await askWorker(url, { question, lang, history, articles, token }, mine.signal, (text, sources) => {
        if (mine.signal.aborted || !text) return;
        partial = text;
        partialSources = sources;
        live.classList.remove('ask-wait');
        renderText(live, text, sources, t.source);
      });
      answer = { role: 'bot', text: result.text, sources: result.sources };
    } catch (e) {
      if (mine.signal.aborted) return;
      const code = e instanceof AssistantError ? e.code : 'down';
      const found = await search;
      const sources = found ? fallbackSources(found, question, lang) : [];
      const outcome = sources.length ? t.found : found ? t.notFound : t.noSearch;
      // Les numéros cités dans une réponse coupée ne correspondent pas à la liste de secours.
      const text = code === 'cut' ? partial.replace(/\s*\[\d+\]/g, '').trim() : '';
      answer = { role: 'bot', text, sources: sources.length ? sources : partialSources, notice: `${t.failures[code]} ${outcome}` };
    }
    if (mine.signal.aborted) return;
    log.push(answer);
    save();
    fill(node, answer);
    status.textContent = [answer.text.replace(/\s*\[\d+\]|[*`]/g, ''), answer.notice].filter(Boolean).join(' ');
    current = undefined;
    send.disabled = false;
  }

  /** Sur mobile, le panneau couvre l'écran : le reste de la page devient inaccessible au clavier. */
  function trap(on: boolean) {
    const full = on && mobile.matches;
    if (full) box.setAttribute('aria-modal', 'true');
    else box.removeAttribute('aria-modal');
    document.documentElement.classList.toggle('ask-full', full);
    for (const node of document.body.children) {
      if (node !== box && node.id !== 'cookie-consent-overlay' && node instanceof HTMLElement) node.inert = full;
    }
  }

  function open({ focus = true } = {}) {
    if (!box.hidden) return;
    box.hidden = false;
    button.hidden = true;
    button.setAttribute('aria-expanded', 'true');
    store.set(OPEN, '1');
    // Dessiné une seule fois : redessiner effacerait la réponse en cours, qui n'est pas encore dans `log`.
    if (drawn) body.scrollTop = scroll;
    else draw();
    drawn = true;
    trap(true);
    guard.start().catch(() => {}); // une nouvelle tentative aura lieu à l'envoi
    // Sur écran tactile, donner le focus au champ ouvrirait le clavier par-dessus les suggestions.
    if (focus) (matchMedia('(hover: hover)').matches ? input : body).focus({ preventScroll: true });
  }
  function hide() {
    trap(false);
    scroll = body.scrollTop; // un élément masqué peut perdre son défilement
    box.hidden = true;
    button.hidden = false;
    button.setAttribute('aria-expanded', 'false');
    store.set(OPEN, '');
    button.focus({ preventScroll: true });
  }

  close.onclick = hide;
  enlarge.onclick = () => {
    const wide = box.classList.toggle('ask-wide');
    const label = wide ? t.reduce : t.enlarge;
    enlarge.title = label;
    enlarge.setAttribute('aria-label', label);
  };
  reset.onclick = () => {
    current?.abort();
    current = undefined;
    send.disabled = false;
    log = [];
    save();
    status.textContent = '';
    draw();
    input.focus();
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    submit(input.value);
  };
  input.oninput = grow;
  input.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      submit(input.value);
    }
  };
  box.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    hide();
  });
  mobile.addEventListener('change', () => trap(!box.hidden));

  return { open };
}
