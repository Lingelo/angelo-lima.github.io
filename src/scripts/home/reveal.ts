// Adds `is-in` to each element the first time it comes into view; CSS plays the entrance from
// there (card cascade, theme path). The hidden "before" state only exists under html.hs-live,
// which main.ts sets after this has run, so nothing is ever hidden without a way back.
export function revealOnce(els: Element[], margin = '0px 0px -12% 0px') {
  const show = (el: Element) => el.classList.add('is-in');
  if (!('IntersectionObserver' in window)) {
    els.forEach(show);
    return;
  }
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        show(e.target);
        io.unobserve(e.target);
      }
    },
    { rootMargin: margin },
  );
  for (const el of els) {
    // Already on screen or scrolled past (reload mid-page, #anchor): shown at once.
    if (el.getBoundingClientRect().top < window.innerHeight * 0.88) show(el);
    else io.observe(el);
  }
}
