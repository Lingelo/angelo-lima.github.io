// Contact wording shared by the home's closing panel (HomeScroll.astro) and the compact contact
// strip of every other page (ContactStrip.astro).
import type { Lang } from '../site';

export const CONTACT: Record<
  Lang,
  { eyebrow: string; title: [string, string, string]; lede: string; writeEmail: string; email: string }
> = {
  fr: {
    eyebrow: 'Contact',
    title: ["Parler technique, ou d'une ", 'mission', '.'],
    lede: 'Écris-moi par mail ou sur LinkedIn.',
    writeEmail: 'Écrire un e-mail ↗',
    email: 'E-mail',
  },
  en: {
    eyebrow: 'Contact',
    title: ['Talk tech, or about a ', 'project', '.'],
    lede: 'Email me or reach out on LinkedIn.',
    writeEmail: 'Send an email ↗',
    email: 'Email',
  },
};
