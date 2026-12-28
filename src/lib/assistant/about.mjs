// Présentation publique d'Angelo, la seule que le modèle reçoit.
// Règle : ni employeur, ni client, ni mission. Ne jamais la remplacer par le contenu de la page
// À propos ou du CV : une consigne ne suffit pas à empêcher un petit modèle de répéter ce qu'il lit.
/** @type {Record<'fr' | 'en', { url: string, title: string, text: string }>} */
export const ABOUT = {
  fr: {
    url: '/aboutme/',
    title: 'À propos d’Angelo Lima',
    text: 'Angelo Lima est staff engineer et AI engineer, développeur depuis 2013. Franco-portugais, il écrit sur l’IA et le développement logiciel. Son parcours est sur cette page.',
  },
  en: {
    url: '/en/aboutme/',
    title: 'About Angelo Lima',
    text: 'Angelo Lima is a staff engineer and AI engineer, and has been a developer since 2013. French-Portuguese, he writes about AI and software development. His background is on this page.',
  },
};
