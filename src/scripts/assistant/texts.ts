import type { Failure } from './client';

export interface Texts {
  locale: string;
  tag: string;
  title: string;
  hello: string;
  placeholder: string;
  send: string;
  close: string;
  enlarge: string;
  reduce: string;
  reset: string;
  more: string;
  sources: string;
  source: string;
  thinking: string;
  waiting: string;
  note: string;
  failures: Record<Failure, string>;
  found: string;
  notFound: string;
  noSearch: string;
  archive: { url: string; label: string };
  ideas: string[];
}

/** Suggestions reprises sous le champ de l'accueil : leur rang dans `ideas`. Mobile ou écran peu haut : moins, ou aucune (AskField.astro). */
export const HOME_IDEAS = [1, 5, 6];

export const TEXTS: Record<'fr' | 'en', Texts> = {
  fr: {
    locale: 'fr-FR',
    tag: 'IA',
    title: 'Demander au blog',
    hello: 'Je suis une IA. Je cherche la réponse dans les articles d’Angelo, et je te montre où je l’ai trouvée.',
    placeholder: 'Ta question',
    send: 'Envoyer',
    close: 'Fermer',
    enlarge: 'Agrandir',
    reduce: 'Réduire',
    reset: 'Nouvelle conversation',
    more: 'D’autres idées',
    sources: 'Sources',
    source: 'Source',
    thinking: 'Je cherche dans les articles…',
    waiting: 'En attente : elle part après la réponse en cours.',
    note: 'Réponses écrites par une IA, qui peut se tromper : vérifie dans l’article cité. Tes questions sont traitées par Cloudflare. N’écris pas de données personnelles.',
    failures: {
      burst: 'Tu vas un peu trop vite pour moi. Réessaie dans une minute.',
      visitor_quota: 'Tu as posé toutes tes questions du jour. Reviens demain.',
      site_quota: 'J’ai atteint ma limite de questions pour aujourd’hui. Reviens demain.',
      bot: 'La vérification anti-robot n’a pas abouti. Réessaie, ou recharge la page.',
      down: 'Je n’arrive pas à répondre pour l’instant.',
      cut: 'Ma réponse s’est arrêtée en route.',
    },
    found: 'En attendant, voici les articles les plus proches :',
    notFound: 'Je n’ai pas trouvé d’article sur ce sujet.',
    noSearch: 'La recherche ne répond pas non plus.',
    archive: { url: '/tags/', label: 'Voir tous les articles' },
    ideas: [
      'Quoi de neuf sur le blog ?',
      'C’est quoi, une dark factory ?',
      'Comment utiliser Claude Code avec un modèle local ?',
      'L’IA va-t-elle remplacer les développeurs, selon Angelo ?',
      'À quoi sert Kaizen ?',
      'Combien coûte Claude Code ?',
      'Par quel article commencer quand on débute ?',
      'L’IA est-elle mauvaise pour la planète ?',
    ],
  },
  en: {
    locale: 'en-GB',
    tag: 'AI',
    title: 'Ask the blog',
    hello: 'I’m an AI. I look for answers in Angelo’s articles, and I show you where I found them.',
    placeholder: 'Your question',
    send: 'Send',
    close: 'Close',
    enlarge: 'Enlarge',
    reduce: 'Shrink',
    reset: 'New conversation',
    more: 'Other ideas',
    sources: 'Sources',
    source: 'Source',
    thinking: 'Searching the articles…',
    waiting: 'Waiting: it goes out after the current answer.',
    note: 'Answers are written by an AI, which can be wrong: check the linked article. Your questions are processed by Cloudflare. Don’t share personal data.',
    failures: {
      burst: 'You’re going a bit too fast for me. Try again in a minute.',
      visitor_quota: 'You’ve used all your questions for today. Come back tomorrow.',
      site_quota: 'I’ve reached my question limit for today. Come back tomorrow.',
      bot: 'The anti-bot check didn’t go through. Try again, or reload the page.',
      down: 'I can’t answer right now.',
      cut: 'My answer stopped halfway.',
    },
    found: 'In the meantime, here are the closest articles:',
    notFound: 'I didn’t find an article on this topic.',
    noSearch: 'Search isn’t responding either.',
    archive: { url: '/en/tags/', label: 'See all articles' },
    ideas: [
      'What’s new on the blog?',
      'What is a dark factory?',
      'How do I run Claude Code with a local model?',
      'What does Angelo think about AI replacing developers?',
      'What is Kaizen for?',
      'How much does Claude Code cost?',
      'Which articles should a beginner read first?',
      'Is AI bad for the planet?',
    ],
  },
};
