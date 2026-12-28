// Workers AI par son API REST, avec la même interface que env.AI et un arrêt net au plafond de neurones.
import { SseReader } from '../src/answer.js';
import { siteTokens } from '../src/prompt.js';

/** @param {{ account: string, token: string, cap: number, rates: { input: number, output: number }, fetcher?: typeof fetch }} o */
export function restAi({ account, token, cap, rates, fetcher = fetch }) {
  const cost = (input, output) => (input * rates.input + output * rates.output) / 1e6;
  const ai = {
    used: 0,
    estimated: 0, // appels sans consommation annoncée
    stopped: false,
    cut: '', // pourquoi la dernière réponse est incomplète ; vide si elle est allée au bout
    async run(model, input) {
      // Réservé au pire cas avant l'appel, corrigé ensuite si l'API annonce la consommation réelle.
      const worst = cost(siteTokens(input.messages.map((m) => m.content).join('')), input.max_completion_tokens);
      if (ai.used + worst > cap) {
        ai.stopped = true;
        throw new Error(`plafond du banc atteint (${Math.round(ai.used)} neurones sur ${cap})`);
      }
      ai.used += worst;
      ai.estimated++;
      ai.cut = '';
      const r = await fetcher(`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${model}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
        signal: AbortSignal.timeout(60_000),
      });
      if (!r.ok || !r.body) throw new Error(`API ${r.status} ${(await r.text()).slice(0, 300)}`);
      const sse = new SseReader();
      const watch = (bytes) => {
        try {
          sse.push(bytes);
        } catch {
          // erreur annoncée dans le flux : le Worker la voit aussi
        }
        ai.cut = sse.truncated ? `plafond de tokens atteint (${input.max_completion_tokens})` : sse.ended ? '' : 'flux fermé sans [DONE]';
      };
      const decoder = new TextDecoder();
      let rest = '';
      let settled = false;
      return r.body.pipeThrough(
        new TransformStream({
          transform(bytes, controller) {
            controller.enqueue(bytes);
            watch(bytes);
            rest += decoder.decode(bytes, { stream: true });
            const lines = rest.split('\n');
            rest = lines.pop();
            for (const line of lines) {
              const usage = !settled && line.includes('"usage"') && parseUsage(line);
              if (!usage) continue;
              settled = true;
              ai.used += cost(usage.prompt_tokens, usage.completion_tokens) - worst;
              ai.estimated--;
            }
          },
          flush: () => watch(),
        }),
      );
    },
  };
  return ai;
}

function parseUsage(line) {
  try {
    const { usage } = JSON.parse(line.replace(/^data:\s*/, ''));
    return usage?.prompt_tokens > 0 && usage.completion_tokens > 0 ? usage : undefined;
  } catch {
    return undefined;
  }
}
