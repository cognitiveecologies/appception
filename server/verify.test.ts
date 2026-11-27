import test from 'node:test';
import assert from 'node:assert/strict';
import { countWords, normalize, verifySegments, joinSegments, verbatimPct } from './verify.ts';
import type { Doc, GenerationOutput } from '../shared/types.ts';

const doc = (id: number, body: string): Doc => ({
  id, kind: 'writing', application: '', project: '', title: 't', type: '', audience: '', written_at: '', outcome: '',
  source_prompt: '', source_word_limit: null, body, created_at: '',
});

test('countWords', () => {
  assert.equal(countWords(''), 0);
  assert.equal(countWords('  a  b\nc '), 3);
});

test('normalize ignores quote/dash/punctuation differences', () => {
  assert.equal(normalize('I’m here — really!'), normalize("i'm here, really"));
});

test('verifySegments keeps real matches and downgrades fakes', () => {
  const out: GenerationOutput = {
    gaps: [], notes: '',
    segments: [
      { text: 'I teach “writing” to teens.', source_doc_id: 1, kind: 'verbatim', new_paragraph: false },
      { text: 'I invented this.', source_doc_id: 1, kind: 'verbatim', new_paragraph: false },
      { text: 'Wrong doc cited.', source_doc_id: 2, kind: 'verbatim', new_paragraph: false },
      { text: 'Also missing id.', source_doc_id: null, kind: 'verbatim', new_paragraph: false },
    ],
  };
  const v = verifySegments(out, [doc(1, 'Hello. I teach "writing" to teens. Bye.'), doc(2, 'Other')]);
  assert.deepEqual(v.segments.map((s) => s.kind), ['verbatim', 'glue', 'glue', 'glue']);
});

test('joinSegments respects paragraph breaks', () => {
  const s = (text: string, p = false) => ({ text, source_doc_id: 1, kind: 'verbatim' as const, new_paragraph: p });
  assert.equal(joinSegments([s('A.'), s('B.'), s('C.', true)]), 'A. B.\n\nC.');
});

test('joinSegments handles single line breaks (CV mode)', () => {
  const s = (text: string, o: object = {}) => ({ text, source_doc_id: 1, kind: 'verbatim' as const, new_paragraph: false, ...o });
  assert.equal(joinSegments([s('EXPERIENCE'), s('- Taught', { line_break: true }), s('- Built', { line_break: true }), s('EDUCATION', { new_paragraph: true })]), 'EXPERIENCE\n- Taught\n- Built\n\nEDUCATION');
});

test('verbatimPct is word-weighted', () => {
  const s = (text: string, kind: 'verbatim' | 'glue') => ({ text, source_doc_id: 1, kind, new_paragraph: false });
  assert.equal(verbatimPct([s('one two three', 'verbatim'), s('four', 'glue')]), 75);
  assert.equal(verbatimPct([]), 0);
});
