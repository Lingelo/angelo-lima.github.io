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

function loadApi(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = SCRIPT;
    s.async = true;
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('turnstile')));
    s.onerror = () => {
      s.remove(); // un prochain essai pourra le recharger
      reject(new Error('turnstile'));
    };
    document.head.append(s);
  });
}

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
    this.starting ??= loadApi().then(
      (api) => {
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
      },
      () => {
        this.starting = undefined;
        throw new Error('turnstile');
      },
    );
    return this.starting;
  }

  /** Un jeton neuf, ou une erreur après 12 s (60 s si le visiteur doit cocher une case). */
  async take(signal: AbortSignal): Promise<string> {
    await this.start();
    const token = this.token || (await this.next(signal));
    this.token = '';
    this.api!.reset(this.id!); // usage unique : on prépare le suivant
    return token;
  }

  private next(signal: AbortSignal): Promise<string> {
    return new Promise((resolve, reject) => {
      const began = Date.now();
      const done = (end: () => void) => {
        clearInterval(timer);
        if (this.waiting === mine) this.waiting = undefined; // une autre question a pu prendre la suite
        end();
      };
      const timer = setInterval(() => {
        const late = Date.now() - began > (this.interactive ? 60_000 : 12_000);
        if (late || signal.aborted) done(() => reject(new Error('turnstile')));
      }, 250);
      const mine = (token: string) => done(() => resolve(token));
      this.waiting = mine;
    });
  }
}
