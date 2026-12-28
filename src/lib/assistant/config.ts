import { ASSISTANT } from '../../site';

// `npm run dev` et `npm run build:essai` : clé de test publique de Turnstile et Worker local.
// Le déploiement lance `npm run build`, qui ne lit que src/site.ts.
const trial = import.meta.env.DEV || import.meta.env.MODE === 'essai';

export const assistantSiteKey: string = trial ? '1x00000000000000000000AA' : ASSISTANT.turnstileSiteKey;
export const assistantUrl: string = trial ? 'http://localhost:8787' : ASSISTANT.url;
