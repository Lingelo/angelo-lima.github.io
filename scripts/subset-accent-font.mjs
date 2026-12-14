// Regenerates public/assets/fonts/playfair-italic-500-accent.woff2: Playfair Display italic,
// pinned to weight 500, reduced to the glyphs listed in src/lib/accent-font.ts (ACCENT_GLYPHS).
//
// Run only when the home's italic words change:
//   npm i --no-save subset-font@2 && node scripts/subset-accent-font.mjs
// subset-font is deliberately not a project dependency (one-off tool, the output is committed).
// Also writes playfair-italic-500-digits.woff2 (the digits the subset lacks, for the archive's
// years). `--digits-only` regenerates that file alone, leaving the main subset byte-identical.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = join(root, 'public/assets/fonts/nuFkD-vYSZviVYUb_rj3ij__anPXDTnogkk7yRZrPA.woff2'); // Google "latin" italic, wght 400–900
const OUT = join(root, 'public/assets/fonts/playfair-italic-500-accent.woff2');

const ts = readFileSync(join(root, 'src/lib/accent-font.ts'), 'utf8');
const m = ts.match(/export const ACCENT_GLYPHS = '([^']*)'/);
if (!m) {
  console.error('ACCENT_GLYPHS not found in src/lib/accent-font.ts');
  process.exit(1);
}
const glyphs = m[1];
// The archive's digits face: the digits the main subset lacks (same rule as ACCENT_DIGITS).
const DIGITS_OUT = join(root, 'public/assets/fonts/playfair-italic-500-digits.woff2');
const digits = [...'0123456789'].filter((ch) => !glyphs.includes(ch)).join('');

let subsetFont;
try {
  subsetFont = (await import('subset-font')).default;
} catch {
  console.error('subset-font is missing: npm i --no-save subset-font@2');
  process.exit(1);
}

const source = readFileSync(SOURCE);
const only = process.argv.includes('--digits-only'); // leave the main subset untouched
for (const [chars, file] of only ? [[digits, DIGITS_OUT]] : [[glyphs, OUT], [digits, DIGITS_OUT]]) {
  if (!chars) continue;
  const out = await subsetFont(source, chars, { targetFormat: 'woff2', variationAxes: { wght: 500 } });
  writeFileSync(file, out);
  console.log(`${chars.length} glyphs "${chars}" — ${source.length} B → ${out.length} B (${file.replace(root + '/', '')})`);
}
