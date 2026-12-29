// Du flux du modèle au flux du navigateur.

/** Lit un flux SSE de Workers AI, quel que soit l'endroit où il est coupé. */
export class SseReader {
  constructor() {
    this.decoder = new TextDecoder();
    this.rest = '';
    this.ended = false; // [DONE] reçu
    this.truncated = false; // arrêté par le plafond de tokens
    this.failed = false; // erreur annoncée dans le flux : la suite est ignorée
  }
  /** @param {Uint8Array} [bytes] sans argument : fin du flux @returns {string} texte reçu */
  push(bytes) {
    this.rest += bytes ? this.decoder.decode(bytes, { stream: true }) : `${this.decoder.decode()}\n`;
    const lines = this.rest.split('\n');
    this.rest = lines.pop();
    let text = '';
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') this.ended = true;
      if (!data || data === '[DONE]') continue;
      let e;
      try {
        e = JSON.parse(data);
      } catch {
        continue;
      }
      if (e.error || e.errors?.length) this.failed = true;
      if (this.failed) break; // le texte qui précède l'erreur, lui, est rendu
      if (e.choices?.[0]?.finish_reason === 'length') this.truncated = true;
      // Deux formes selon le modèle ; le raisonnement (delta.reasoning…) est ignoré.
      text += e.choices?.[0]?.delta?.content ?? (typeof e.response === 'string' ? e.response : '');
    }
    return text;
  }
}

const GROUP = /^\[\s*\d+(?:\s*[,;]\s*\d+)*\s*\]/;
const OPEN_GROUP = /^\[[\d\s,;]{0,60}$/;

/**
 * Filtre le texte au fil de l'eau : `[11, 22]` devient `[11][22]`, un numéro inconnu disparaît,
 * un `<think>…</think>` aussi. Ce qui est entre accents graves n'est pas touché : `arr[0]` est du code.
 * Un morceau peut couper n'importe où : on garde de côté ce qui n'est pas encore décidable.
 */
export class AnswerFilter {
  /** @param {{ id: number }[]} sources */
  constructor(sources) {
    this.sources = new Map(sources.map((s) => [s.id, s]));
    this.cited = new Set();
    this.buffer = '';
    this.code = ''; // accents graves ouvrants en cours
    this.thinking = false;
  }

  /** @param {string} text @param {boolean} [final] @returns {{ text: string, sources: object[] }} sources citées pour la première fois */
  push(text, final = false) {
    let buf = this.buffer + text;
    let out = '';
    const fresh = [];
    while (buf) {
      if (this.thinking) {
        const end = buf.indexOf('</think>');
        if (end < 0) {
          buf = final ? '' : buf.slice(-7);
          break;
        }
        buf = buf.slice(end + 8);
        this.thinking = false;
        continue;
      }
      const at = buf.search(/[ \t]*\[|[ \t]+$|[<`\n]/);
      if (at < 0) {
        out += buf;
        buf = '';
        break;
      }
      out += buf.slice(0, at);
      buf = buf.slice(at);

      if (buf[0] === '\n') {
        if (this.code.length < 3) this.code = ''; // un code en ligne ne passe pas à la ligne
        out += '\n';
        buf = buf.slice(1);
      } else if (buf[0] === '`') {
        const run = buf.match(/^`+/)[0];
        if (run.length === buf.length && !final) break;
        if (!this.code) this.code = run;
        else if (this.code === run) this.code = '';
        out += run;
        buf = buf.slice(run.length);
      } else if (buf[0] === '<') {
        if (!this.code && buf.startsWith('<think>')) {
          this.thinking = true;
          buf = buf.slice(7);
        } else if (!this.code && !final && '<think>'.startsWith(buf)) {
          break;
        } else {
          out += '<';
          buf = buf.slice(1);
        }
      } else {
        // Espaces éventuels, puis un crochet ou la fin du morceau.
        const space = buf.match(/^[ \t]*/)[0];
        const bracket = buf.slice(space.length);
        if (!bracket) {
          if (!final) break;
          buf = '';
        } else if (this.code) {
          out += `${space}[`;
          buf = bracket.slice(1);
        } else if (GROUP.test(bracket)) {
          const group = bracket.match(GROUP)[0];
          const known = group.match(/\d+/g).map(Number).filter((id) => this.sources.has(id));
          for (const id of known) {
            if (this.cited.has(id)) continue;
            this.cited.add(id);
            fresh.push(this.sources.get(id));
          }
          if (known.length) out += space + known.map((id) => `[${id}]`).join('');
          buf = bracket.slice(group.length);
        } else if (OPEN_GROUP.test(bracket)) {
          if (!final) break;
          buf = bracket.length > 1 ? '' : bracket.slice(1); // réponse coupée au milieu d'une citation
        } else {
          out += `${space}[`;
          buf = bracket.slice(1);
        }
      }
    }
    this.buffer = buf;
    return { text: out, sources: fresh };
  }
}

const GROUP_MS = 100; // rythme visé pour le texte affiché
const GROUP_MAX = 4096; // octets, une dizaine de tokens : le plus qu'une pause du modèle puisse retenir
const VIEW = 16_384;

/**
 * Lecture du modèle par groupes de tokens. Il envoie un morceau par token, et chaque passage du réseau au JavaScript
 * coûte bien plus de CPU que son contenu (README, « Limites connues »). `readAtLeast`, propre à Cloudflare, accumule
 * sans réveiller le Worker : on lui demande ce que le modèle a produit en 100 ms au rythme de la lecture précédente.
 * Ailleurs (tests, banc), ou si le flux n'est pas fait d'octets : un morceau à la fois.
 */
function modelReader(upstream, now) {
  let reader;
  try {
    reader = upstream.getReader({ mode: 'byob' });
  } catch {
    // flux JavaScript ordinaire
  }
  if (!reader?.readAtLeast) {
    reader?.releaseLock();
    reader = upstream.getReader();
    return { read: () => reader.read(), cancel: () => reader.cancel() };
  }
  let least = 1;
  let last = now();
  return {
    /** @param {boolean} group faux tant qu'aucun texte n'est parti : le premier n'attend pas */
    async read(group) {
      const result = await reader.readAtLeast(group ? least : 1, new Uint8Array(VIEW));
      const size = result.value?.length ?? 0;
      const at = now();
      // Au plus le double de la lecture précédente : deux tokens arrivés collés ne font pas croire à un modèle rapide.
      least = Math.max(1, Math.min(GROUP_MAX, 2 * size, Math.round((size * GROUP_MS) / Math.max(1, at - last))));
      last = at;
      return result;
    },
    cancel: () => reader.cancel(),
  };
}

/**
 * Flux NDJSON vers le navigateur : {s: source} avant sa première citation, {d: texte}, puis {done} ou {error}.
 * @param {ReadableStream<Uint8Array>} upstream @param {{ id: number }[]} sources @param {() => number} [now]
 */
export function answerStream(upstream, sources, now = Date.now) {
  const reader = modelReader(upstream, now);
  const sse = new SseReader();
  const filter = new AnswerFilter(sources);
  const encoder = new TextEncoder();
  let written = false;

  return new ReadableStream({
    async pull(controller) {
      const send = (...events) => controller.enqueue(encoder.encode(events.map((e) => `${JSON.stringify(e)}\n`).join('')));
      try {
        for (;;) {
          const { value, done } = await reader.read(written);
          const part = filter.push(sse.push(done ? undefined : value), done);
          const events = part.sources.map((s) => ({ s }));
          if (part.text) events.push({ d: part.text });
          if (part.text.trim()) written = true;
          if (sse.failed) {
            send(...events);
            throw new Error('model stream error');
          }
          if (done) {
            // Une réponse coupée n'est jamais annoncée comme complète.
            if (!sse.ended || sse.truncated) events.push({ error: 'model' });
            else events.push(written ? { done: true } : { error: 'empty' });
            send(...events);
            controller.close();
            return;
          }
          if (events.length) {
            send(...events);
            return;
          }
        }
      } catch {
        send({ error: 'model' });
        controller.close();
        reader.cancel().catch(() => {});
      }
    },
    cancel: () => reader.cancel(), // le visiteur est parti : on arrête le modèle
  });
}
