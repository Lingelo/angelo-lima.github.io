// Home page entry point. Static HTML is complete without this file; it only adds motion.
import { watchVisible } from './engine';
import { Mesh, meshState } from './mesh';
import { setupHero } from './hero';
import { setupThemes } from './themes';
import { setupReel } from './reel';
import { fitText, setupClose, setupCopy } from './close';

/** After the first frame has been presented, so context creation and shader compilation never delay it. */
const afterPaint = (fn: () => void) => requestAnimationFrame(() => setTimeout(fn, 0));

export function start() {
  const root = document.querySelector<HTMLElement>('.hs-root');
  if (!root) return;
  const html = document.documentElement;
  const motion = html.classList.contains('hs-motion');

  // Keep the pins under the sticky nav, whatever its height becomes (fonts, resize).
  const nav = document.querySelector<HTMLElement>('.site-nav');
  if (nav && 'ResizeObserver' in window) {
    new ResizeObserver(() => html.style.setProperty('--hs-nav-h', `${nav.offsetHeight}px`)).observe(nav);
  }

  setupCopy(root);
  const giant = root.querySelector<HTMLElement>('.hs-giant__fit');
  if (giant) fitText(giant);

  // Without motion the CSS gradients under the canvases are the static version: no GPU context.
  if (!motion) return;

  // The scroll sections only write to the shared state, so they start now and the gradients join
  // later: the hero's after the first paint, the closing panel's when it comes within a screen.
  const heroState = meshState();
  const closeState = meshState();
  const heroSection = root.querySelector<HTMLElement>('[data-stage="hero"]');
  const closeSection = root.querySelector<HTMLElement>('[data-stage="close"]');
  const heroCanvas = root.querySelector<HTMLCanvasElement>('canvas[data-gl="hero"]');
  const closeCanvas = root.querySelector<HTMLCanvasElement>('canvas[data-gl="close"]');
  if (heroCanvas) {
    afterPaint(() => new Mesh(heroCanvas, { state: heroState, gain: 0.95, centerDark: 1, pointerArea: heroSection }));
  }
  if (closeCanvas) {
    const panel = root.querySelector<HTMLElement>('.hs-panel');
    let made = false;
    const stop = watchVisible(
      closeCanvas,
      (v) => {
        if (!v || made) return;
        made = true;
        afterPaint(() => {
          stop();
          new Mesh(closeCanvas, { state: closeState, gain: 1.05, centerDark: 0.25, pointerArea: panel });
        });
      },
      '100% 0px',
    );
  }

  if (heroSection) setupHero(heroSection, heroState);
  const themes = root.querySelector<HTMLElement>('[data-stage="themes"]');
  if (themes) setupThemes(themes);
  const reel = root.querySelector<HTMLElement>('[data-stage="reel"]');
  if (reel) setupReel(reel);
  if (closeSection) setupClose(closeSection, closeState);
  html.classList.add('hs-live');
}
