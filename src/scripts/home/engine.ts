// One requestAnimationFrame loop for the whole home page. Every scroll-driven section and both
// WebGL panels subscribe to it; nothing else on the page runs its own loop.
//
// No smooth-scroll library: native scrolling is left alone (anchors, keyboard, find-in-page and
// the browser's own inertia keep working). Instead each section eases its own progress towards
// the real scroll position, which gives the same soft motion without taking over the scrollbar.

export const clamp = (v: number, min = 0, max = 1) => Math.min(max, Math.max(min, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Where v sits between a and b, clamped to 0–1: the unit every beat is written in. */
export const range = (v: number, a: number, b: number) => clamp((v - a) / (b - a));
export const smoothstep = (t: number) => t * t * (3 - 2 * t);
export const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

type FrameFn = (time: number, dt: number) => void;
const subscribers = new Set<FrameFn>();
let raf = 0;
let last = 0;

function loop(time: number) {
  const dt = last ? Math.min(0.05, (time - last) / 1000) : 1 / 60;
  last = time;
  subscribers.forEach((fn) => fn(time, dt));
  raf = requestAnimationFrame(loop);
}

export function onFrame(fn: FrameFn): () => void {
  subscribers.add(fn);
  if (!raf) raf = requestAnimationFrame(loop);
  return () => {
    subscribers.delete(fn);
    if (!subscribers.size && raf) {
      cancelAnimationFrame(raf);
      raf = 0;
      last = 0;
    }
  };
}

/** Height of the sticky nav: pinned stages stick right under it. */
export function navHeight(): number {
  const v = getComputedStyle(document.documentElement).getPropertyValue('--hs-nav-h');
  return parseFloat(v) || 0;
}

export interface DriveOptions {
  /** 'pin': progress through a tall section with a sticky child (0 when its top reaches the nav,
   *  1 when the pinned child is about to leave). 'pass': progress of a normal section moving
   *  through the viewport (0 when its top is at 85% of the screen, 1 when its bottom is at 35%). */
  mode?: 'pin' | 'pass';
  /** Per-second easing rate of the displayed progress towards the real one. */
  rate?: number;
}

/**
 * Calls render(p) for one section, only while it is near the screen and only when the eased
 * progress actually moved. That guard is what keeps a long page cheap.
 */
export function drive(section: HTMLElement, render: (p: number) => void, opts: DriveOptions = {}) {
  const { mode = 'pin', rate = 9 } = opts;
  let shown = -1;
  let drawn = -1;
  return onFrame((_t, dt) => {
    const rect = section.getBoundingClientRect();
    const vh = window.innerHeight;
    if (rect.bottom < -vh * 0.25 || rect.top > vh * 1.25) {
      shown = -1; // re-enter without easing from a stale value
      return;
    }
    let target: number;
    if (mode === 'pin') {
      const top = navHeight();
      const travel = Math.max(1, rect.height - (vh - top));
      target = clamp((top - rect.top) / travel);
    } else {
      target = clamp((vh * 0.85 - rect.top) / Math.max(1, rect.height + vh * 0.5));
    }
    shown = shown < 0 ? target : shown + (target - shown) * (1 - Math.exp(-dt * rate));
    if (Math.abs(target - shown) < 0.0004) shown = target;
    if (Math.abs(shown - drawn) < 0.00005) return;
    drawn = shown;
    render(shown);
  });
}

/** Fires once per visibility change; used to pause WebGL off screen. */
export function watchVisible(el: Element, cb: (visible: boolean) => void, margin = '10%') {
  if (!('IntersectionObserver' in window)) {
    cb(true);
    return () => {};
  }
  const io = new IntersectionObserver(([e]) => cb(e.isIntersecting), { rootMargin: margin });
  io.observe(el);
  return () => io.disconnect();
}
