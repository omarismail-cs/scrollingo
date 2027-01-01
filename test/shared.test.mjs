import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const scope = {};
new Function('globalThis', readFileSync(new URL('../extension/shared.js', import.meta.url), 'utf8'))(scope);
const S = scope.SCROLLINGO;
const found = (sentence, word) => {
  const at = S.locate(sentence, word);
  return at && [at.index, sentence.slice(at.index, at.index + at.length)];
};

test('a saved word is found as a whole word, not inside another one', () => {
  assert.deepEqual(found('Ella vio el perro.', 'el'), [9, 'el']);
  assert.deepEqual(found('Cuando yo tenía seis años vi en un libro', 'en'), [29, 'en']);
  assert.deepEqual(found('Él dijo: ¿El perro?', 'el'), [10, 'El']);
  assert.deepEqual(found('ذهب الولد إلى ولد', 'ولد'), [14, 'ولد']);
});

test('phrases, punctuation and missing words', () => {
  assert.deepEqual(found('Hoy, sin embargo, llueve.', 'sin embargo'), [5, 'sin embargo']);
  assert.deepEqual(found('¿Qué tal (bien)?', '¿Qué tal (bien)?'), [0, '¿Qué tal (bien)?']);
  assert.equal(found('Nada que ver', 'perro'), null);
  assert.equal(found('Nada', ''), null);
});

test('letters that change length in lower case do not shift the match', () => {
  assert.deepEqual(found('İİ büyük ev', 'ev'), [9, 'ev']);
});

test('Chinese and Japanese are split into words', () => {
  const zh = '我喜欢看书，因为很有意思。';
  const words = S.words(zh);
  assert.ok(words.some((w) => w.text === '喜欢'));
  assert.ok(words.every((w) => w.text.length <= 4 && zh.startsWith(w.text, w.index)));
  assert.ok(S.words('私は学生です。').some((w) => w.text === '学生'));
  assert.deepEqual(found(zh, '喜欢'), [1, '喜欢']);
});

test('words in spaced languages keep their apostrophes', () => {
  assert.deepEqual(S.words("Aujourd’hui, l'eau 2x").map((w) => w.text), ['Aujourd’hui', "l'eau", '2x']);
});
