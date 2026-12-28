import assert from 'node:assert/strict';
import { test } from 'node:test';
import { articleBody, buildIndex, chunk, createSearch, retrieve, tokens } from './search.mjs';

const NOW = Date.parse('2026-12-28');
const pad = 'Une phrase de remplissage, sans rapport, qui donne de la longueur à la section. '.repeat(3);
const doc = (slug, title, body, date = '2026-01-01') => ({ slug, title, date, tags: [], body });
const DOCS = [
  doc('usine', 'Une usine logicielle', `${pad}\n\n## Matériel\n\nLe serveur tourne sur un processeur Celeron. ${pad}\n\n## Prix\n\nCela coûte 20 euros par mois. ${pad}`, '2026-12-01'),
  doc('commits', 'Nommer ses commits', `Bien nommer un message de commit. ${pad}`),
  doc('zelda', 'Un jeu d’enfance', `Le jeu vidéo de mon enfance. ${pad}`),
];
const search = createSearch(JSON.parse(JSON.stringify(buildIndex(DOCS)))); // comme après téléchargement

test('mots : accents, pluriels et mots vides', () => {
  assert.deepEqual(tokens('Les développeurs'), tokens('developpeur'));
  assert.deepEqual(tokens('le la de et the of'), []);
  assert.deepEqual(tokens('version 5.5'), [tokens('version')[0], '5.5']);
});

test('retrouve l’article et la section', () => {
  const [first] = retrieve(search, 'Quel processeur pour le serveur ?', '', NOW);
  assert.equal(first.doc.slug, 'usine');
  assert.equal(chunk(DOCS[0].body)[first.parts[0]].head, 'Matériel');
});

test('question de suivi : hérite des mots de la précédente', () => {
  assert.equal(retrieve(search, 'et combien par mois ?', 'C’est quoi, une usine logicielle ?', NOW)[0].doc.slug, 'usine');
  assert.deepEqual(retrieve(search, 'et ça ?', '', NOW), []);
});

test('rien de commun : aucun résultat, aucune erreur', () => {
  assert.deepEqual(retrieve(search, 'bacalhau', '', NOW), []);
  assert.deepEqual(retrieve(search, '???', '', NOW), []);
  assert.deepEqual(retrieve(search, 'constructor __proto__ toString', '', NOW), []);
  assert.deepEqual(createSearch(buildIndex([]))('usine'), []);
});

test('à pertinence égale, le plus récent passe devant', () => {
  const s = createSearch(buildIndex([doc('vieux', 'Sujet', `Le même texte exactement. ${pad}`, '2023-01-01'), doc('neuf', 'Sujet', `Le même texte exactement. ${pad}`, '2026-12-01')]));
  assert.equal(s('sujet', { now: NOW })[0].doc.slug, 'neuf');
});

test('corps d’un article : ni métadonnées, ni images, mais ses séparateurs', () => {
  const md = '---\ntitle: "T"\n---\n\n# T\n\n![image](/a.png)\nTexte\n\n---\n\nSuite\n';
  assert.equal(articleBody(md), '# T\n\n\nTexte\n\n---\n\nSuite');
  assert.equal(articleBody('Sans en-tête'), 'Sans en-tête');
});

test('découpage : un ## dans un bloc de code n’est pas un titre', () => {
  const parts = chunk(`${pad}\n\`\`\`bash\n## commentaire\n\`\`\`\n\n## Vrai titre\n\n${pad}`);
  assert.deepEqual(parts.map((p) => p.head), ['', 'Vrai titre']);
});
