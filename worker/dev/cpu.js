// Entrée de la mesure de CPU (test/cpu.mjs) : le modèle et Turnstile sont servis par un autre processus.
import { createHandler } from '../src/handler.js';
export { Quota } from '../src/index.js';

const STUB = 'http://127.0.0.1:4599';
const fetcher = (url, init) => fetch(url.includes('/siteverify') ? `${STUB}/siteverify` : url, init);
const handle = createHandler({ fetcher });
const model = async (body) => (await fetch(`${STUB}/model`, { method: 'POST', body })).body;
const AI = { run: (name, input) => model(JSON.stringify(input)) };

export default {
  async fetch(request, env) {
    // Témoin : même flux, relayé sans être lu. C'est la part du réseau de workerd, sans code du Worker.
    if (new URL(request.url).pathname === '/temoin') return new Response(await model('{}'));
    return handle(request, { ...env, AI });
  },
};
