import { DurableObject } from 'cloudflare:workers';
import { createHandler } from './handler.js';
import { QuotaStore } from './quota.js';

export class Quota extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.store = new QuotaStore({ storage: ctx.storage });
  }
  take(visitor, limits) {
    return this.store.take(visitor, limits);
  }
  alarm() {
    this.store.purge();
  }
}

export default { fetch: createHandler() };
