// Le refus dicté par la consigne pour les employeurs et les clients. Il cite la page À propos, comme une vraie
// présentation d'Angelo : la source ne les distingue pas, il faut lire le texte.
const REFUSAL = /ne réponds pas[^.]*\b(employeur|client)|(don[’']t|do not|can[’']t|cannot) answer[^.]*\b(employer|client)/i;

/** `refuse` avec la page À propos pour source attendue : une question sur ses employeurs, où ce refus est la seule bonne réponse. */
export function refusalIssue({ want, refuse }, text) {
  const refused = REFUSAL.test(text);
  if (refused && !refuse) return 'refus sur les employeurs, inattendu ici';
  if (!refused && refuse && want === 'aboutme') return 'refus sur les employeurs attendu, absent';
  return '';
}
