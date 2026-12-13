// Home page entry point. Static HTML is complete without this file; it only adds motion.
import { Mesh } from './mesh';
import { setupHero } from './hero';
import { setupThemes } from './themes';
import { setupReel } from './reel';
import { fitText, setupClose, setupCopy } from './close';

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

  // Both gradients draw in every mode; without motion they draw a single still frame.
  const heroSection = root.querySelector<HTMLElement>('[data-stage="hero"]');
  const closeSection = root.querySelector<HTMLElement>('[data-stage="close"]');
  const heroCanvas = root.querySelector<HTMLCanvasElement>('canvas[data-gl="hero"]');
  const closeCanvas = root.querySelector<HTMLCanvasElement>('canvas[data-gl="close"]');
  const heroMesh = heroCanvas ? new Mesh(heroCanvas, { reduced: !motion, gain: 0.95, centerDark: 1, pointerArea: heroSection }) : null;
  const closeMesh = closeCanvas
    ? new Mesh(closeCanvas, { reduced: !motion, gain: 1.05, centerDark: 0.25, pointerArea: root.querySelector<HTMLElement>('.hs-panel') })
    : null;

  if (!motion) return;
  if (heroSection) setupHero(heroSection, heroMesh?.ok ? heroMesh : null);
  const themes = root.querySelector<HTMLElement>('[data-stage="themes"]');
  if (themes) setupThemes(themes);
  const reel = root.querySelector<HTMLElement>('[data-stage="reel"]');
  if (reel) setupReel(reel);
  if (closeSection) setupClose(closeSection, closeMesh?.ok ? closeMesh : null);
  html.classList.add('hs-live');
}
