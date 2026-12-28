// Entrée de développement : le vrai Worker avec un faux modèle. Jamais déployée.
import { createHandler } from '../src/handler.js';
import { fakeAi } from './fake-model.js';
export { Quota } from '../src/index.js';

const handle = createHandler();
const AI = fakeAi({ delay: 25 });
export default { fetch: (request, env) => handle(request, { ...env, AI }) };
