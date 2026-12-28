// Turnstile et identité d'un visiteur. L'adresse IP ne sort jamais de ce fichier en clair.
import { Refusal } from './input.js';

const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
export const ACTION = 'assistant'; // même valeur dans src/scripts/assistant/turnstile.ts
const TEST_SECRET = /^[123]x0{10}/; // clés de test publiques : elles acceptent n'importe qui

const isDev = (env) => env.ENVIRONMENT === 'development'; // absent de wrangler.jsonc, donc faux en production

/** Le secret, ou un refus : sans vrai secret, la production ne répond à personne. */
export function turnstileSecret(env) {
  const secret = env.TURNSTILE_SECRET;
  if (!secret || (TEST_SECRET.test(secret) && !isDev(env))) throw new Refusal(503, 'unavailable');
  return secret;
}

export async function checkTurnstile(env, token, fetcher) {
  const secret = turnstileSecret(env);
  if (!token) throw new Refusal(403, 'bot');
  let result;
  try {
    const r = await fetcher(SITEVERIFY, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret, response: token }),
      signal: AbortSignal.timeout(5000),
    });
    result = await r.json();
  } catch {
    throw new Refusal(503, 'unavailable'); // vérification impossible : on refuse
  }
  if (result?.success !== true) throw new Refusal(403, 'bot');
  if (isDev(env)) return; // les clés de test renvoient hostname=example.com, sans action
  const hosts = allowedOrigins(env).map((o) => new URL(o).hostname);
  if (!hosts.includes(result.hostname) || result.action !== ACTION) throw new Refusal(403, 'bot');
}

export const allowedOrigins = (env) =>
  String(env.ALLOWED_ORIGINS ?? '').split(',').map((o) => o.trim()).filter(Boolean);

/** Une IPv6 est ramenée à son /64 : un même abonné en change librement les 64 derniers bits. */
export function network(ip) {
  const v4 = ip.match(/^(?:::ffff:)?(\d+\.\d+\.\d+\.\d+)$/i);
  if (v4) return v4[1];
  if (!ip.includes(':')) return ip;
  const [head, tail] = ip.toLowerCase().split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':');
}

const hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Empreinte du visiteur pour la journée. Sans le secret du Worker, elle ne permet pas de retrouver l'adresse. */
export async function visitorId(env, request, now) {
  const text = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', text.encode(turnstileSecret(env)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const ip = network(request.headers.get('CF-Connecting-IP') ?? 'inconnue');
  const day = new Date(now).toISOString().slice(0, 10);
  return hex(await crypto.subtle.sign('HMAC', key, text.encode(`${day}|${ip}`)));
}
