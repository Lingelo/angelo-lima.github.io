import { drive, easeOutCubic, lerp, range, smoothstep } from './engine';
import type { Mesh } from './mesh';

// Beats, as windows of the hero's pinned progress:
// 0.02–0.12  eyebrow, subtitle and buttons step back
// 0.05–0.32  the title splits into layers: each word to its own depth; outline echoes open out
// 0.22–0.62  the promise resolves word by word in the middle (title words dim behind it)
// 0.60–0.82  the words come back together; 0.72–0.84 the lock-up line appears under them
// 0.78–0.88  the light sinks into the ground
// 0.88–1.00  the ground climbs over the stage and hands over to the themes
const SPLIT: [number, number] = [0.05, 0.32];
const JOIN: [number, number] = [0.6, 0.82];

// Where each title word goes at full split: x (vw), y (vh), scale, opacity, blur (px).
// Near layers grow and stay sharp, far layers shrink, dim and blur.
const LAYERS: [number, number, number, number, number][] = [
  [-15, -17, 1.16, 1, 0], // first name: near, up-left
  [19, -25, 0.7, 0.4, 2.2], // last name: far, up-right
  [-14, 23, 0.76, 0.45, 1.6], // third word: far, down-left
  [8, 13, 1.32, 1, 0], // the accent word: nearest, down-right
];

export function setupHero(section: HTMLElement, mesh: Mesh | null) {
  const words = [...section.querySelectorAll<HTMLElement>('.hs-w')];
  const echoes = [...section.querySelectorAll<HTMLElement>('.hs-echo')];
  const fades = [...section.querySelectorAll<HTMLElement>('.hs-hero__fade')];
  const promise = [...section.querySelectorAll<HTMLElement>('.hs-pw')];
  const inner = section.querySelector<HTMLElement>('.hs-hero__inner');
  const lockup = section.querySelector<HTMLElement>('.hs-lockup');
  const hint = section.querySelector<HTMLElement>('.hs-hud__hint');
  const bar = section.querySelector<HTMLElement>('.hs-hud__bar > i');
  const apron = section.querySelector<HTMLElement>('.hs-apron');
  const bg = section.querySelector<HTMLElement>('.hs-hero__bg');
  const W = promise.length;

  return drive(section, (p) => {
    const phone = window.innerWidth < 768;
    const f = phone ? 0.55 : 1;
    const split = smoothstep(range(p, ...SPLIT)) * (1 - smoothstep(range(p, ...JOIN)));
    // While the promise is up, the title steps far back so the two never fight.
    const behind = smoothstep(range(p, 0.2, 0.32)) * (1 - smoothstep(range(p, 0.56, 0.68)));

    words.forEach((w, i) => {
      const [x, y, s, o, b] = LAYERS[i % LAYERS.length];
      const scale = 1 + (s - 1) * split;
      w.style.transform = `translate3d(${x * split * f}vw, ${y * split * (phone ? 0.7 : 1)}vh, 0) scale(${scale})`;
      w.style.opacity = String((1 + (o - 1) * split) * (1 - 0.78 * behind));
      const blur = b * split + behind * 3;
      w.style.filter = blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : '';
    });

    const out = range(p, 0.02, 0.12);
    fades.forEach((el, i) => {
      const k = smoothstep(range(out, i * 0.15, 1));
      el.style.opacity = String(1 - k);
      el.style.transform = `translate3d(0, ${-k * 2.5}rem, 0)`;
      el.style.visibility = k > 0.99 ? 'hidden' : ''; // out of the tab order once gone
    });

    echoes.forEach((e, i) => {
      const k = i + 1;
      const open = smoothstep(range(p, 0.06 + i * 0.05, 0.34 + i * 0.05));
      const gone = range(p, 0.5, 0.7);
      e.style.opacity = String(open * (1 - gone) * (0.55 - i * 0.13));
      e.style.transform = `translate3d(${(i - 1) * 3 * open * f}vw, ${-i * 2 * open}vh, 0) scale(${lerp(0.7, 1 + k * 0.55, open)})`;
    });

    promise.forEach((w, i) => {
      const a = 0.24 + (i / Math.max(1, W)) * 0.22;
      const k = easeOutCubic(range(p, a, a + 0.08));
      const leave = smoothstep(range(p, 0.58, 0.68));
      w.style.opacity = String(k * (1 - leave));
      w.style.transform = `translate3d(0, ${((1 - k) * 0.45 - leave * 0.35).toFixed(3)}em, 0)`;
      const blur = (1 - k) * 10 + leave * 8;
      w.style.filter = blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : '';
    });

    if (lockup) {
      const k = easeOutCubic(range(p, 0.72, 0.84));
      lockup.style.opacity = String(k);
      lockup.style.letterSpacing = `${lerp(0.5, 0.18, k)}em`;
    }

    // The light fades to the ground before the apron climbs: an opaque layer sliding over a live
    // WebGL canvas composited as a white band in Chromium's software renderer.
    const dark = smoothstep(range(p, 0.78, 0.88));
    if (bg) bg.style.opacity = String(1 - dark);
    if (mesh) mesh.paused = dark > 0.999;

    const exit = smoothstep(range(p, 0.88, 1));
    if (inner) inner.style.transform = `translate3d(0, ${-exit * 16}vh, 0)`;
    if (apron) apron.style.transform = `translate3d(0, ${(1 - exit) * 100}%, 0)`;
    if (hint) hint.style.opacity = String(1 - range(p, 0, 0.06));
    if (bar) bar.style.transform = `scaleX(${p.toFixed(4)})`;

    if (mesh) {
      mesh.scroll = p;
      mesh.energy = split;
    }
  });
}
