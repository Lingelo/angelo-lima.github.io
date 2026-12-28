// Cloudflare Turnstile, chargé à l'ouverture du chat seulement. Un jeton par question.
interface TurnstileApi {
  render(el: HTMLElement, options: Record<string, unknown>): string;
  reset(id: string): void;
}
declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const ACTION = 'assistant'; // vérifiée par le Worker (worker/src/visitor.js)
const PATIENCE = 12_000;
let tries = 0;

function loadApi(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    const fail = () => {
      clearTimeout(timer);
      s.remove(); // un prochain essai pourra le recharger
      reject(new Error('turnstile'));
    };
    const timer = setTimeout(fail, PATIENCE); // une requête en suspens ne déclenche ni onload ni onerror
    // À la même adresse, Chrome rattache la nouvelle balise à la requête en suspens au lieu d'en lancer une.
    s.src = tries++ ? `${SCRIPT}&essai=${tries}` : SCRIPT;
    s.async = true;
    s.onload = () => {
      if (!window.turnstile) return fail();
      clearTimeout(timer);
      resolve(window.turnstile);
    };
    s.onerror = fail;
    document.head.append(s);
  });
}

/** Ne se termine que si la question est annulée. */
const cancelled = (signal: AbortSignal) =>
  new Promise<never>((_, reject) => {
    const stop = () => reject(new Error('turnstile'));
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });
  });

export class Guard {
  private api?: TurnstileApi;
  private id?: string;
  private token = '';
  private interactive = false;
  private waiting?: (token: string) => void;
  private starting?: Promise<void>;
  private readonly el: HTMLElement;
  private readonly siteKey: string;
  private readonly lang: string;

  constructor(el: HTMLElement, siteKey: string, lang: string) {
    this.el = el;
    this.siteKey = siteKey;
    this.lang = lang;
  }

  /** Prépare un jeton pendant que le visiteur écrit. Sans effet si c'est déjà fait. */
  start(): Promise<void> {
    this.starting ??= loadApi()
      .then((api) => {
        this.api = api;
        this.id = api.render(this.el, {
          sitekey: this.siteKey,
          action: ACTION,
          language: this.lang,
          theme: 'dark',
          appearance: 'interaction-only',
          size: this.el.clientWidth < 300 ? 'compact' : 'flexible',
          callback: (token: string) => {
            this.interactive = false;
            this.token = token;
            this.waiting?.(token);
          },
          'before-interactive-callback': () => (this.interactive = true),
          'expired-callback': () => (this.token = ''), // le widget en redemande un seul
          'error-callback': () => true, // il réessaie seul ; take() finit par abandonner
        });
      })
      .catch(() => {
        this.starting = undefined; // la question suivante repart de zéro
        throw new Error('turnstile');
      });
    return this.starting;
  }

  /** Un jeton neuf, ou une erreur après 12 s, chargement compris (60 s si le visiteur doit cocher une case). */
  async take(signal: AbortSignal): Promise<string> {
    const began = Date.now();
    // L'annulation libère la question sans arrêter le chargement : la suivante en profite.
    await Promise.race([cancelled(signal), this.start()]);
    const token = this.token || (await this.next(signal, began));
    this.token = '';
    this.api!.reset(this.id!); // usage unique : on prépare le suivant
    return token;
  }

  private next(signal: AbortSignal, began: number): Promise<string> {
    return new Promise((resolve, reject) => {
      const done = (end: () => void) => {
        clearInterval(timer);
        if (this.waiting === mine) this.waiting = undefined; // une autre question a pu prendre la suite
        end();
      };
      const timer = setInterval(() => {
        const late = Date.now() - began > (this.interactive ? 60_000 : PATIENCE);
        if (late || signal.aborted) done(() => reject(new Error('turnstile')));
      }, 250);
      const mine = (token: string) => done(() => resolve(token));
      this.waiting = mine;
    });
  }
}
