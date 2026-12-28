// Faux Workers AI : même interface que env.AI, aucun réseau. Sert aux tests, au banc et à `npm run dev`.
// Le mot-clé [panne], [quota], [vide] ou [coupure] dans la question déclenche le cas voulu.
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Découpe volontairement au milieu des citations et des caractères accentués. */
export function sseStream(text, { size = 7, delay = 0, breakAt = Infinity } = {}) {
  const pieces = text.match(new RegExp(`[\\s\\S]{1,${size}}`, 'g')) ?? [];
  const bytes = new TextEncoder().encode(
    pieces.slice(0, breakAt).map((content) => `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content } }] })}\n\n`).join('') +
      (breakAt === Infinity ? 'data: [DONE]\n\n' : ''),
  );
  const step = 97; // premier : ne tombe jamais sur les limites de lignes
  let at = 0;
  return new ReadableStream({
    async pull(c) {
      if (at >= bytes.length) {
        if (breakAt === Infinity) c.close();
        else c.error(new Error('connexion perdue'));
        return;
      }
      if (delay) await wait(delay);
      c.enqueue(bytes.slice(at, (at += step)));
    },
  });
}

export function fakeAi({ delay = 0, onCall = () => {} } = {}) {
  return {
    async run(model, input) {
      onCall(model, input);
      const user = input.messages.at(-1).content;
      const question = user.split('QUESTION DU VISITEUR\n').at(-1);
      if (question.includes('[quota]')) throw new Error('3036: You have used up your daily free allocation of 10,000 neurons.');
      if (question.includes('[panne]')) throw new Error('3040: Capacity temporarily exceeded, please try again.');
      if (question.includes('[vide]')) return sseStream('');
      const ids = [...new Set([...user.matchAll(/<(?:article|extrait) (?:id|article)="(\d+)"/g)].map((m) => +m[1]))];
      const about = +input.messages[0].content.match(/\[(\d+)\][^\n]*$/)[1];
      const [a = about, b = a] = ids;
      const text = input.messages[0].content.includes('Réponds en anglais')
        ? `Simulated answer: Angelo covers this in **two articles** [${a}, ${b}].\n\n- First point, with \`code[0]\` [${a}].\n- Second point, dated [${b}] and an unknown source [999].`
        : `Réponse simulée : Angelo en parle dans **deux articles** [${a}, ${b}].\n\n- Premier point, avec \`code[0]\` [${a}].\n- Deuxième point, daté [${b}] et une source inconnue [999].`;
      return sseStream(text, { delay, breakAt: question.includes('[coupure]') ? 6 : Infinity });
    },
  };
}
