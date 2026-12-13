import { clamp, drive, easeOutCubic, range } from './engine';

// The path draws one leg per theme over WINDOW of the stage's progress; the rider follows the
// leg being drawn; each node lights up when the line reaches it, and the readout follows it.
const WINDOW: [number, number] = [0.06, 0.9];

interface ThemeInfo {
  name: string;
  count: number;
  desc: string;
}

export function setupThemes(section: HTMLElement) {
  const nodes = [...section.querySelectorAll<HTMLElement>('.hs-node')];
  const info: ThemeInfo[] = nodes.map((n) => ({
    name: n.querySelector('.hs-node__name')?.textContent ?? '',
    count: parseInt(n.querySelector('.hs-node__count')?.textContent ?? '0', 10) || 0,
    desc: '',
  }));
  // Curated subtitles are not in the node links; they come in a data attribute.
  const nowIdx = section.querySelector<HTMLElement>('.hs-now__idx b');
  const nowCount = section.querySelector<HTMLElement>('.hs-now__count');
  const nowName = section.querySelector<HTMLElement>('.hs-now__name');
  const nowDesc = section.querySelector<HTMLElement>('.hs-now__desc');
  const descs = (section.dataset.descs ?? '').split('\u001f');
  info.forEach((t, i) => (t.desc = descs[i] ?? ''));

  const phoneMq = matchMedia('(max-width: 767px)');
  let stop: () => void = () => {};
  let current = -1;

  const svgFor = () => section.querySelector<SVGSVGElement>(phoneMq.matches ? '.hs-map__svg--m' : '.hs-map__svg--d');

  const start = () => {
    stop();
    const svg = svgFor();
    if (!svg) return;
    const legs = [...svg.querySelectorAll<SVGPathElement>('.hs-map__legs path')];
    const lengths = legs.map((l) => l.getTotalLength());
    const rider = svg.querySelector<SVGGElement>('.hs-map__rider');
    const phone = phoneMq.matches;
    current = -1;

    stop = drive(
      section,
      (p) => {
        // Phones: the map is not pinned, so the drawing follows the section through the screen.
        const u = range(p, ...(phone ? ([0.12, 0.72] as [number, number]) : WINDOW)) * legs.length;
        const active = legs.length ? clamp(Math.floor(u), 0, legs.length - 1) : 0;

        legs.forEach((path, i) => {
          const k = easeOutCubic(clamp(u - i));
          path.style.strokeDashoffset = String(1 - k);
          if (i === active && rider) {
            const pt = path.getPointAtLength(lengths[i] * k);
            rider.setAttribute('transform', `translate(${pt.x.toFixed(1)} ${pt.y.toFixed(1)})`);
          }
        });

        // Node i is reached when leg i-1 is complete (node 0 is where the line starts).
        const reached = nodes.length === 1 ? 0 : clamp(Math.floor(u + 0.02), 0, nodes.length - 1);
        if (reached !== current) {
          current = reached;
          nodes.forEach((n, i) => {
            n.classList.toggle('is-on', i <= reached);
            n.classList.toggle('is-now', i === reached);
          });
          const t = info[reached];
          if (t) {
            if (nowIdx) nowIdx.textContent = String(reached + 1).padStart(2, '0');
            if (nowCount) nowCount.textContent = String(t.count);
            if (nowName) nowName.textContent = t.name;
            if (nowDesc) nowDesc.textContent = t.desc;
          }
        }
      },
      { mode: phone ? 'pass' : 'pin' },
    );
  };

  start();
  phoneMq.addEventListener?.('change', start);
  return () => {
    stop();
    phoneMq.removeEventListener?.('change', start);
  };
}
