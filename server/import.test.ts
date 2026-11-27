import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyExtraction } from './import.ts';

const paste = `Q1. Describe your practice (max 150 words)
I make quiet sculptures from salvaged timber.

Q2. Why now? (100 words)
I want time to finish a body of work.`;

test('verifyExtraction flags answers that are not in the paste', () => {
  const r = verifyExtraction(paste, {
    application_name: 'X', organization: '',
    items: [
      { question: 'Describe your practice', word_limit: 150, answer: 'I make quiet sculptures from salvaged timber.', type: 'short answer' },
      { question: 'Why now?', word_limit: 100, answer: 'I want time to complete a body of work.', type: 'short answer' },
      { question: 'Empty', word_limit: null, answer: '  ', type: '' },
    ],
  });
  assert.equal(r.items.length, 2);
  assert.deepEqual(r.items.map((i) => i.answer_verified), [true, false]);
  assert.deepEqual(r.items.map((i) => i.question_verified), [true, true]);
  assert.equal(r.items[0].answer_words, 7);
});

test('verifyExtraction sanitises word limits', () => {
  const r = verifyExtraction(paste, { items: [{ question: 'q', word_limit: -5, answer: 'I make quiet sculptures', type: '' }] });
  assert.equal(r.items[0].word_limit, null);
});
