import { clamp, drive, navHeight, range } from './engine';

// Desktop: the section is pinned and vertical scroll slides the row sideways. The card nearest
// the focus line is sharp and full size; the rest dim and shrink with distance; each picture
// drifts inside its frame. Phones: a native swipe, with the counter and bar following it.
const WINDOW: [number, number] = [0.05, 0.95];
const FOCUS = 0.6; // focus line, as a fraction of the viewport width

export function setupReel(section: HTMLElement) {
  const track = section.querySelector<HTMLElement>('.hs-reel__track');
  if (!track) return () => {};
  const cards = [...track.querySelectorAll<HTMLElement>('.hs-card')];
  const imgs = cards.map((c) => c.querySelector<HTMLElement>('.hs-card__frame img'));
  const bar = section.querySelector<HTMLElement>('.hs-bar > i');
  const now = section.querySelector<HTMLElement>('.hs-reel__now');
  const total = Math.max(1, cards.length - 1); // the last card is "All articles", not counted
  const phoneMq = matchMedia('(max-width: 767px)');
  let stop: () => void = () => {};
  let shownIndex = -1;

  const setCount = (i: number) => {
    const n = Math.min(total, i + 1);
    if (n !== shownIndex && now) {
      shownIndex = n;
      now.textContent = String(n).padStart(2, '0');
    }
  };

  const reset = () => {
    track.style.transform = '';
    cards.forEach((c, i) => {
      c.style.opacity = '';
      c.style.transform = '';
      const img = imgs[i];
      if (img) img.style.transform = '';
    });
  };

  const startDesktop = () => {
    stop = drive(section, (p) => {
      const vw = window.innerWidth;
      const k = range(p, ...WINDOW);
      // offsetLeft is the untransformed layout position, stable while the track moves.
      const travel = Math.max(0, track.offsetLeft + track.scrollWidth - vw * 0.94);
      track.style.transform = `translate3d(${(-k * travel).toFixed(1)}px, 0, 0)`;

      const rects = cards.map((c) => c.getBoundingClientRect()); // read everything, then write
      let nearest = 0;
      let best = Infinity;
      rects.forEach((r, i) => {
        const off = (r.left + r.width / 2 - vw * FOCUS) / vw;
        const a = clamp(Math.abs(off) * 1.5);
        cards[i].style.opacity = String(1 - a * 0.5);
        cards[i].style.transform = `scale(${(1 - a * 0.08).toFixed(4)})`;
        const img = imgs[i];
        if (img) img.style.transform = `translate3d(${(off * -60).toFixed(1)}px, 0, 0) scale(1.15)`;
        if (Math.abs(off) < best) {
          best = Math.abs(off);
          nearest = i;
        }
      });
      if (bar) bar.style.transform = `scaleX(${k.toFixed(4)})`;
      setCount(nearest);
    });

    // Keyboard: a focused card off to the side scrolls the page to where the reel shows it.
    const onFocus = (e: FocusEvent) => {
      const i = cards.findIndex((c) => c.contains(e.target as Node));
      if (i < 0) return;
      const rect = section.getBoundingClientRect();
      const travel = rect.height - (window.innerHeight - navHeight());
      const k = cards.length > 1 ? i / (cards.length - 1) : 0;
      const p = WINDOW[0] + k * (WINDOW[1] - WINDOW[0]);
      window.scrollTo({ top: window.scrollY + rect.top - navHeight() + p * travel, behavior: 'auto' });
    };
    track.addEventListener('focusin', onFocus);
    const stopDrive = stop;
    stop = () => {
      stopDrive();
      track.removeEventListener('focusin', onFocus);
    };
  };

  const startPhone = () => {
    let queued = false;
    const update = () => {
      queued = false;
      const max = track.scrollWidth - track.clientWidth;
      const k = max > 0 ? track.scrollLeft / max : 0;
      if (bar) bar.style.transform = `scaleX(${k.toFixed(4)})`;
      setCount(Math.round(k * (cards.length - 1)));
    };
    const onScroll = () => {
      if (!queued) {
        queued = true;
        requestAnimationFrame(update);
      }
    };
    track.addEventListener('scroll', onScroll, { passive: true });
    update();
    stop = () => track.removeEventListener('scroll', onScroll);
  };

  // Thumbnails are lazy so they never compete with the hero; once the reel is a screen away,
  // load them all, otherwise cards waiting off to the right would pop in as they slide past.
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        imgs.forEach((img) => img instanceof HTMLImageElement && (img.loading = 'eager'));
        io.disconnect();
      },
      { rootMargin: '100% 0px' },
    );
    io.observe(section);
  }

  const start = () => {
    stop();
    reset();
    shownIndex = -1;
    if (phoneMq.matches) startPhone();
    else startDesktop();
  };

  start();
  phoneMq.addEventListener?.('change', start);
  return () => {
    stop();
    phoneMq.removeEventListener?.('change', start);
  };
}
