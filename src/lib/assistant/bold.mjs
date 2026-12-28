/**
 * Retire les `**` d'un gras pas encore refermé : réponse en cours d'écriture, ou coupée.
 * Ceux qui sont dans du code en ligne (`src/**`) ne comptent pas et ne bougent pas.
 * @param {string} line
 */
export function hideOpenBold(line) {
  const bare = line.replace(/`[^`]*(?:`|$)/g, (code) => ' '.repeat(code.length));
  if (bare.split('**').length % 2) return line;
  const at = bare.lastIndexOf('**');
  return line.slice(0, at) + line.slice(at + 2);
}
