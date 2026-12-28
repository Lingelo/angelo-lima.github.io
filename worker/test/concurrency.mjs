// Flux et concurrence contre le vrai workerd et son Durable Object SQLite : node test/concurrency.mjs
// Il faut `npm run dev` ici, et `npm run preview:essai` à la racine.
const SITE = 'http://localhost:4321';
// Au hasard : les compteurs du Worker local survivent d'un lancement à l'autre.
const visitor = () => `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 256)).join('.')}`;
const post = (ip) =>
  fetch('http://localhost:8787', {
    method: 'POST',
    headers: { Origin: SITE, 'Content-Type': 'application/json', 'CF-Connecting-IP': ip },
    body: JSON.stringify({ lang: 'fr', token: 'XXXX.DUMMY.TOKEN.XXXX', question: 'Quel est le sujet ?', articles: [{ slug: 'conventional-commits', parts: [0] }] }),
  });

const r = await post(visitor());
const lines = (await r.text()).trim().split('\n').map((l) => JSON.parse(l));
console.log(`flux : ${r.status}, ${lines.length} événements, dernier ${JSON.stringify(lines.at(-1))}`);
console.log(lines.map((e) => e.d ?? '').join(''));

const count = {};
const same = visitor();
for (const x of await Promise.all(Array.from({ length: 25 }, () => post(same)))) {
  const body = await x.text();
  const key = x.ok ? '200' : `${x.status} ${JSON.parse(body).error}`;
  count[key] = (count[key] ?? 0) + 1;
}
console.log('25 requêtes simultanées du même visiteur :', JSON.stringify(count));
