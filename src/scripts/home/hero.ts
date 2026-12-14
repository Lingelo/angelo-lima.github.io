import { drive, lerp, range, smoothstep } from './engine';
import type { MeshState } from './mesh';

// The hero is one screen at most and is not pinned. The title assembles on arrival (a CSS
// animation of `transform`, so the text is painted from the first frame), then, while that first
// screen scrolls away, it comes apart into layers: this script writes the separate `translate`,
// `scale`, `filter` and `opacity` properties, which compose with the arrival transform.
//
// Per word: x vw, y vh, scale, opacity, blur px at full split.
const LAYERS: [number, number, number, number, number][] = [
  [-12, -10, 1.12, 0.9, 0],
  [14, -14, 0.75, 0.45, 2],
  [-10, 12, 0.8, 0.5, 1.5],
  [6, 8, 1.25, 0.9, 0],
];

export function setupHero(section: HTMLElement, mesh: MeshState) {
  const words = [...section.querySelectorAll<HTMLElement>('.hs-w')];
  const echoes = [...section.querySelectorAll<HTMLElement>('.hs-echo')];
  const fades = [...section.querySelectorAll<HTMLElement>('.hs-hero__fade')];
  const cue = section.querySelector<HTMLElement>('.hs-cue');

  return drive(
    section,
    (p) => {
      const phone = window.innerWidth < 768;
      const f = phone ? 0.5 : 1;
      const split = smoothstep(range(p, 0, 0.8));

      words.forEach((w, i) => {
        const [x, y, s, o, b] = LAYERS[i % LAYERS.length];
        w.style.setProperty('translate', `${(x * split * f).toFixed(2)}vw ${(y * split * f).toFixed(2)}vh`);
        w.style.setProperty('scale', (1 + (s - 1) * split).toFixed(4));
        w.style.opacity = (1 + (o - 1) * split).toFixed(3);
        const blur = b * split;
        w.style.filter = blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : '';
      });

      // The lines under the title leave first, before the scattered words can cross them, and
      // they drift down, away from the title (drifting up slid the subtitle into "Développeur").
      const k = smoothstep(range(p, 0, 0.14));
      fades.forEach((el) => {
        el.style.opacity = String(1 - k);
        el.style.setProperty('translate', `0 ${(k * 1).toFixed(3)}rem`);
        el.style.visibility = k > 0.99 ? 'hidden' : ''; // out of the tab order once gone
      });

      echoes.forEach((e, i) => {
        const open = smoothstep(range(p, 0.04 + i * 0.06, 0.6 + i * 0.06));
        e.style.opacity = (open * (0.5 - i * 0.12)).toFixed(3);
        e.style.setProperty('scale', lerp(0.75, 1 + (i + 1) * 0.4, open).toFixed(4));
      });

      if (cue) cue.style.opacity = String(1 - range(p, 0, 0.15));

      mesh.scroll = p;
      mesh.energy = split;
    },
    { mode: 'leave' },
  );
}
