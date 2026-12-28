// Compteurs du jour (UTC, comme le quota de Workers AI) : par visiteur et pour tout le site.
// Un seul Durable Object tient les deux, donc un seul endroit décide.

const dayOf = (now) => new Date(now).toISOString().slice(0, 10);
const nextDay = (now) => Date.parse(dayOf(now)) + 86_400_000;
const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');

export class QuotaStore {
  /** @param {{ storage: any, now?: () => number }} options storage : ctx.storage d'un Durable Object SQLite */
  constructor({ storage, now = Date.now }) {
    this.storage = storage;
    this.sql = storage.sql;
    this.now = now;
    this.sql.exec('CREATE TABLE IF NOT EXISTS salt (day TEXT PRIMARY KEY, value TEXT NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS used (day TEXT, who TEXT, n INTEGER NOT NULL, PRIMARY KEY (day, who))');
  }

  /** Jour courant et son sel. Au changement de jour, efface tout ce qui précède. */
  today() {
    const now = this.now();
    const day = dayOf(now);
    const [row] = this.sql.exec('SELECT value FROM salt WHERE day = ?', day).toArray();
    if (row) return { day, salt: row.value };
    this.purge(day);
    const salt = hex(crypto.getRandomValues(new Uint8Array(32)));
    this.sql.exec('INSERT INTO salt (day, value) VALUES (?, ?)', day, salt);
    this.storage.setAlarm(nextDay(now)); // efface même si personne ne vient le lendemain
    return { day, salt };
  }

  purge(day = dayOf(this.now())) {
    this.sql.exec('DELETE FROM used WHERE day <> ?', day);
    this.sql.exec('DELETE FROM salt WHERE day <> ?', day);
  }

  /** Compte une question, ou dit quel plafond est atteint. */
  async take(visitor, { perVisitor, total }) {
    for (;;) {
      const { day, salt } = this.today();
      const who = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}|${visitor}`)));
      if (this.today().salt !== salt) continue; // minuit est passé pendant le calcul
      // À partir d'ici, aucun await : lecture et écriture forment un seul bloc, sûr sous des requêtes simultanées.
      const used = (key) => this.sql.exec('SELECT n FROM used WHERE day = ? AND who = ?', day, key).toArray()[0]?.n ?? 0;
      if (used(who) >= perVisitor) return { ok: false, reason: 'visitor_quota' };
      if (used('total') >= total) return { ok: false, reason: 'site_quota' };
      for (const key of [who, 'total']) {
        this.sql.exec('INSERT INTO used (day, who, n) VALUES (?, ?, 1) ON CONFLICT (day, who) DO UPDATE SET n = n + 1', day, key);
      }
      return { ok: true };
    }
  }
}
