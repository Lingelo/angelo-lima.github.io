import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Thread } from './thread.ts';

const PAGE = { article: 'orca' };

test('champ vide : rien à envoyer, rien en attente', () => {
  const thread = new Thread();
  for (const raw of ['', '   ', '\n\t']) assert.equal(thread.add(raw, PAGE), false);
  assert.equal(thread.next(), undefined);
  assert.equal(thread.busy, false);
});

test('une question part tout de suite, nettoyée et bornée à 400 caractères', () => {
  const thread = new Thread();
  assert.equal(thread.add('  Bonjour ?  '), true);
  assert.equal(thread.next().text, 'Bonjour ?');
  assert.equal(thread.busy, true);
  assert.equal(thread.next(), undefined);
  assert.equal(thread.busy, false);
  thread.add('x'.repeat(500));
  assert.equal(thread.next().text.length, 400);
});

test('réponse en cours : les questions attendent leur tour, dans l’ordre', () => {
  const thread = new Thread();
  thread.add('Une ?');
  thread.next();
  assert.equal(thread.add('Deux ?', {}), true);
  assert.equal(thread.add('Trois ?', {}), true);
  assert.equal(thread.next().text, 'Deux ?');
  assert.equal(thread.next().text, 'Trois ?');
  assert.equal(thread.next(), undefined);
});

test('double clic : la même question n’est pas posée deux fois', () => {
  const thread = new Thread();
  thread.add('Une ?', {});
  thread.next();
  assert.equal(thread.add('Une ?', {}), false, 'déjà en cours');
  thread.add('Deux ?', {});
  assert.equal(thread.add(' Deux ? ', {}), false, 'déjà en attente');
  thread.next();
  thread.next();
  assert.equal(thread.add('Une ?', {}), true, 'réponse finie : on peut la reposer');
});

test('même phrase en cours sans article, puis depuis l’encadré : ce n’est pas la même question', () => {
  const thread = new Thread();
  thread.add('Combien ça coûte ?');
  thread.next();
  assert.equal(thread.add('Combien ça coûte ?', PAGE), true);
  assert.equal(thread.add('Combien ça coûte ?', PAGE), false, 'double clic dans l’encadré');
  assert.equal(thread.next().article, 'orca');
});

test('article favorisé : la question de l’encadré et ses suites seulement', () => {
  const thread = new Thread();
  thread.add('Avant ?');
  assert.equal(thread.next().article, '');
  thread.add('Combien ça coûte ?', PAGE);
  assert.equal(thread.next().article, 'orca');
  thread.add('Et en local ?');
  assert.equal(thread.next().article, 'orca');
  thread.reset();
  thread.add('Et après ?');
  assert.equal(thread.next().article, '', 'nouvelle conversation');
});

test('encadré pendant une réponse : l’article ne vaut qu’à partir de sa question', () => {
  const thread = new Thread();
  thread.add('Une ?');
  const running = thread.next();
  thread.add('Combien ça coûte ?', PAGE);
  assert.equal(running.article, '');
  assert.equal(thread.next().article, 'orca');
});

test('question venue de la page : complète, elle n’hérite pas des mots de la précédente', () => {
  const thread = new Thread();
  thread.add('Une ?', {});
  assert.equal(thread.next().followUp, false);
  thread.add('Et en local ?');
  assert.equal(thread.next().followUp, true);
});

test('nouvelle conversation : ce qui attendait est oublié', () => {
  const thread = new Thread();
  thread.add('Une ?');
  thread.next();
  thread.add('Deux ?', PAGE);
  thread.reset();
  assert.equal(thread.busy, false);
  assert.equal(thread.next(), undefined);
});
