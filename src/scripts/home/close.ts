import { drive, easeOutCubic, lerp, range } from './engine';
import type { Mesh } from './mesh';

/**
 * Sizes a one-line word to the full width of its container by measurement, not vw:
 * measure at a probe size, scale to the available width. Re-fits when the web font arrives
 * (its metrics differ from the fallback's) and on resize.
 */
export function fitText(el: HTMLElement, max = 260) {
  const parent = el.parentElement;
  if (!parent) return () => {};
  const PROBE = 100;
  const fit = () => {
    el.style.fontSize = `${PROBE}px`;
    const cs = getComputedStyle(parent);
    const available = parent.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const natural = el.offsetWidth; // layout box, unaffected by per-letter transforms
    if (natural > 0 && available > 0) el.style.fontSize = `${Math.min(max, (PROBE * available) / natural)}px`;
  };
  fit();
  document.fonts?.ready.then(fit).catch(() => {});
  if (!('ResizeObserver' in window)) return () => {};
  const ro = new ResizeObserver(fit);
  ro.observe(parent);
  return () => ro.disconnect();
}

/** The copy button only appears where the Clipboard API exists. */
export function setupCopy(root: ParentNode) {
  root.querySelectorAll<HTMLButtonElement>('.hs-copy').forEach((btn) => {
    if (!navigator.clipboard?.writeText) return;
    const label = btn.textContent ?? '';
    btn.hidden = false;
    btn.addEventListener('click', () => {
      navigator.clipboard
        .writeText(btn.dataset.copy ?? '')
        .then(() => {
          btn.textContent = btn.dataset.done ?? label;
          setTimeout(() => (btn.textContent = label), 1800);
        })
        .catch(() => {
          /* permission refused: the address stays visible and selectable next to the button */
        });
    });
  });
}

// Beats, as the section passes through the screen (it is not pinned):
// 0.00–0.30  the panel opens out from an inset
// 0.10–0.42  the giant word's letters rise one after another
export function setupClose(section: HTMLElement, mesh: Mesh | null) {
  const panel = section.querySelector<HTMLElement>('.hs-panel');
  const letters = [...section.querySelectorAll<HTMLElement>('.hs-ch')];
  const n = letters.length;
  return drive(
    section,
    (p) => {
      const open = easeOutCubic(range(p, 0, 0.3));
      if (panel) {
        panel.style.clipPath = open > 0.999 ? 'none' : `inset(${lerp(5, 0, open).toFixed(2)}% ${lerp(4, 0, open).toFixed(2)}% round 28px)`;
      }
      letters.forEach((l, i) => {
        const a = 0.1 + (i / Math.max(1, n)) * 0.2;
        const k = easeOutCubic(range(p, a, a + 0.12));
        l.style.opacity = String(k);
        l.style.transform = k > 0.999 ? 'none' : `translate3d(0, ${((1 - k) * 0.5).toFixed(3)}em, 0)`;
      });
      if (mesh) {
        mesh.energy = open;
        mesh.scroll = p * 0.5;
      }
    },
    { mode: 'pass' },
  );
}
