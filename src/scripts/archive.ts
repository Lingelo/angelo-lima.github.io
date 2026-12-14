// The archive's behaviour (ArchivePage.astro). Everything it touches is already in the HTML; without
// this script the page is complete and static. Standalone on purpose: importing from
// src/scripts/home would put a shared chunk in the home's bundle.
//   1. Theme filter: the pills (links to the tag pages) become toggle buttons that filter the
//      timeline; year counts and the year index follow; the state is announced (role=status) and
//      kept in the URL hash, which is also the legacy anchor (/tags/#IA).
//   2. The gold thread draws down the years as you scroll, once (never undraws).
//   3. Rows and year headings enter once.
//   4. The year index marks the year on screen.
// prefers-reduced-motion: 1 and 4 only.

interface Strings {
  one: string;
  many: string;
  status: string; // "{n} {articles} … {tag}"
  statusAll: string; // "… {n}"
}

const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ''));

export function initArchive() {
  const root = document.querySelector<HTMLElement>('[data-archive]');
  if (!root) return;
  const L = JSON.parse(root.dataset.i18n || '{}') as Strings;
  const word = (n: number) => (n === 1 ? L.one : L.many);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const years = [...root.querySelectorAll<HTMLElement>('[data-year]')].map((el) => ({
    el,
    rows: [...el.querySelectorAll<HTMLElement>('.ar-row')].map((row) => ({
      row,
      tags: JSON.parse(row.dataset.tags || '[]') as string[],
    })),
    link: root.querySelector<HTMLElement>(`[data-year-link="${el.dataset.year}"]`),
  }));

  /* ---------------------------------------------------------------- 2 · thread */

  const timeline = root.querySelector<HTMLElement>('.ar-timeline');
  const ink = root.querySelector<HTMLElement>('.ar-thread__ink');
  let drawn = 0;
  let queued = false;
  let motion = false; // the thread is only driven when motion is welcome (else CSS keeps it drawn)
  const draw = () => {
    queued = false;
    if (!motion || !timeline || !ink) return;
    const r = timeline.getBoundingClientRect();
    // The ink reaches the point 70% down the viewport: a year's dot lights as it arrives.
    const p = Math.min(1, Math.max(0, (innerHeight * 0.7 - r.top) / Math.max(1, r.height)));
    if (p <= drawn) return;
    drawn = p;
    ink.style.transform = `scaleY(${p.toFixed(4)})`;
    if (p >= 1) removeEventListener('scroll', onScroll);
  };
  const onScroll = () => {
    if (!queued) {
      queued = true;
      requestAnimationFrame(draw);
    }
  };

  /* ---------------------------------------------------------------- 1 · filter */

  const pills = [...root.querySelectorAll<HTMLAnchorElement>('a[data-tag]')];
  const allBtn = root.querySelector<HTMLButtonElement>('[data-tag-all]');
  const status = root.querySelector<HTMLElement>('[data-status]');
  const known = new Set(pills.map((p) => p.dataset.tag!));
  let active: string | null = null;

  const setCount = (el: Element | null, n: number) => {
    el?.querySelectorAll('[data-count]').forEach((c) => (c.textContent = String(n)));
    el?.querySelectorAll('[data-word]').forEach((c) => (c.textContent = word(n)));
  };

  function select(tag: string | null, fromUser: boolean) {
    active = tag && known.has(tag) ? tag : null;
    let total = 0;
    for (const y of years) {
      let n = 0;
      for (const { row, tags } of y.rows) {
        const show = !active || tags.includes(active);
        row.hidden = !show;
        if (show) n++;
      }
      total += n;
      y.el.hidden = n === 0;
      setCount(y.el, n);
      if (y.link) {
        y.link.hidden = n === 0;
        setCount(y.link, n);
      }
    }
    for (const p of pills) p.setAttribute('aria-pressed', String(p.dataset.tag === active));
    allBtn?.setAttribute('aria-pressed', String(!active));
    if (status) {
      status.textContent = active
        ? fill(L.status, { n: total, articles: word(total), tag: active })
        : fill(L.statusAll, { n: total });
    }
    if (fromUser) {
      const url = active ? `#${encodeURIComponent(active)}` : location.pathname + location.search;
      history.replaceState(history.state, '', url);
    }
    onScroll(); // the timeline's height changed
  }

  for (const p of pills) {
    p.setAttribute('role', 'button');
    p.addEventListener('click', (e) => {
      // A modified click still opens the tag page (new tab, etc.).
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      select(active === p.dataset.tag ? null : p.dataset.tag!, true);
      p.scrollIntoView({ block: 'nearest', inline: 'nearest' }); // phones: the pills scroll sideways
    });
    // role=button: Space activates too (Enter already clicks a link).
    p.addEventListener('keydown', (e) => {
      if (e.key === ' ') {
        e.preventDefault();
        p.click();
      }
    });
  }
  if (allBtn) {
    allBtn.closest('li')!.hidden = false;
    allBtn.addEventListener('click', () => select(null, true));
  }

  const fromHash = () => {
    let h = '';
    try {
      h = decodeURIComponent(location.hash.slice(1));
    } catch {
      /* malformed escape: no filter */
    }
    if (known.has(h)) select(h, false);
    else if (active && !h) select(null, false);
  };
  addEventListener('hashchange', fromHash);
  select(null, false);
  fromHash();

  /* ---------------------------------------------------------------- 4 · current year */

  if ('IntersectionObserver' in window) {
    const spy = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          for (const y of years) y.link?.querySelector('a')?.removeAttribute('aria-current');
          years.find((y) => y.el === e.target)?.link?.querySelector('a')?.setAttribute('aria-current', 'location');
        }
      },
      { rootMargin: '-35% 0px -60% 0px' },
    );
    for (const y of years) spy.observe(y.el);
  }

  if (reduce || !('IntersectionObserver' in window)) return;

  /* ---------------------------------------------------------------- 3 · entrances */

  const io = new IntersectionObserver(
    (entries) => {
      let k = 0;
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const el = e.target as HTMLElement;
        el.style.setProperty('--ar-d', `${Math.min(k++, 8) * 45}ms`);
        el.classList.add('is-in');
        io.unobserve(el);
      }
    },
    { rootMargin: '0px 0px -8% 0px' },
  );
  root.querySelectorAll('[data-reveal]').forEach((el) => io.observe(el));

  // Hide the "before" states and the undrawn thread only now that both are driven.
  motion = true;
  root.classList.add('ar-motion');
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', onScroll, { passive: true });
  draw();
}
