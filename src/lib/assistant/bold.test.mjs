import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hideOpenBold } from './bold.mjs';

test('gras inachevé : les étoiles disparaissent, le code garde les siennes', () => {
  for (const [line, expected] of [
    ['dans **d', 'dans d'],
    ['**un** puis **deux', '**un** puis deux'],
    ['**ouvert avec `src/**`', 'ouvert avec `src/**`'],
    ['`src/**/*.ts`', '`src/**/*.ts`'],
    ['**Glob** : `src/**`', '**Glob** : `src/**`'],
    ['`a/**` et `b/**`', '`a/**` et `b/**`'],
    ['code en cours `src/**', 'code en cours `src/**'],
    ['rien', 'rien'],
  ]) {
    assert.equal(hideOpenBold(line), expected);
  }
});
