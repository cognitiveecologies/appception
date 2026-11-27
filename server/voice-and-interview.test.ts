import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadVoiceGuide, stripFrontmatter, withVoice } from './voice.ts';
import { newTextStats, NEW_TEXT_MAX_WORDS } from '../shared/newtext.ts';
import { buildInterviewPrompt, normalizeInterview } from './interview.ts';
import { CV_OUTPUT_SCHEMA, OUTPUT_SCHEMA, SYSTEM_PROMPT } from './prompt.ts';
import { toOutput } from './claude.ts';
import type { Application, Doc, Prompt, Segment } from '../shared/types.ts';

const seg = (text: string, kind: Segment['kind']): Segment => ({ text, kind, source_doc_id: null, new_paragraph: false });
const words = (n: number) => Array.from({ length: n }, () => 'w').join(' ');

test('a voice skill loads without its frontmatter and reaches the system prompt', () => {
  const dir = mkdtempSync(join(tmpdir(), 'voice-'));
  const file = join(dir, 'SKILL.md');
  writeFileSync(file, '---\nname: voice\n---\n# Application voice\n\nShort declaratives. Concrete nouns before abstractions.\n');
  const guide = loadVoiceGuide(file);
  assert.ok(!guide.startsWith('---'));
  assert.match(guide, /Concrete nouns/);
  const system = withVoice(SYSTEM_PROMPT, guide);
  assert.match(system, /<voice_guide>[\s\S]*Application voice[\s\S]*<\/voice_guide>/);
  assert.ok(system.startsWith(SYSTEM_PROMPT));
});

test('without a voice skill the system prompt is unchanged', () => {
  assert.equal(loadVoiceGuide(join(tmpdir(), 'no-such-dir', 'SKILL.md')), '');
  assert.equal(withVoice(SYSTEM_PROMPT, ''), SYSTEM_PROMPT);
});

test('the example voice skill is a template with frontmatter', () => {
  const tpl = readFileSync(new URL('../skills/example-voice/SKILL.md', import.meta.url), 'utf8');
  assert.match(tpl, /^---\nname: /);
});

test('stripFrontmatter only removes a leading block', () => {
  assert.equal(stripFrontmatter('---\nname: x\n---\nBody\n---\nnot frontmatter'), 'Body\n---\nnot frontmatter');
  assert.equal(stripFrontmatter('No frontmatter'), 'No frontmatter');
});

test('new-text limits: a sentence or two is fine, more is flagged', () => {
  assert.equal(newTextStats([seg(words(100), 'verbatim')]).words, 0);
  const ok = newTextStats([seg(words(200), 'verbatim'), seg(words(20), 'new')]);
  assert.equal(ok.words, 20);
  assert.equal(ok.over, false);
  assert.equal(newTextStats([seg(words(500), 'verbatim'), seg(words(NEW_TEXT_MAX_WORDS + 1), 'new')]).over, true, 'too many words');
  assert.equal(newTextStats([seg(words(60), 'verbatim'), seg(words(20), 'new')]).over, true, 'too large a share (25%)');
});

test('the writing schema asks for missing_content and allows "new"; the CV schema does neither', () => {
  assert.ok(OUTPUT_SCHEMA.required.includes('missing_content'));
  assert.deepEqual(OUTPUT_SCHEMA.properties.segments.items.properties.kind.enum, ['verbatim', 'glue', 'new']);
  assert.ok(!('missing_content' in CV_OUTPUT_SCHEMA.properties));
  assert.deepEqual(CV_OUTPUT_SCHEMA.properties.segments.items.properties.kind.enum, ['verbatim', 'glue']);
});

test('toOutput keeps "new" segments and the missing_content flag', () => {
  const out = toOutput({
    segments: [
      { text: 'a', source_doc_id: 1, kind: 'verbatim', new_paragraph: false },
      { text: 'b', source_doc_id: null, kind: 'new', new_paragraph: false },
      { text: 'c', source_doc_id: null, kind: 'weird', new_paragraph: false },
    ],
    gaps: ['plans'],
    missing_content: true,
    notes: '',
  });
  assert.deepEqual(out.segments.map((s) => s.kind), ['verbatim', 'new', 'glue']);
  assert.equal(out.missing_content, true);
  assert.equal(toOutput({ segments: [], gaps: [], notes: '' }).missing_content, false);
});

const doc: Doc = {
  id: 7, kind: 'writing', application: '', project: '', title: 'Statement', type: '', audience: '', written_at: '', outcome: '',
  source_prompt: '', source_word_limit: null, body: 'I make quilts.', created_at: '',
};
const app: Application = { id: 1, kind: 'writing', name: 'Residency', org: 'Tidewater', project: 'Nets', deadline: '', vibe_notes: '', created_at: '' };
const prompt: Prompt = { id: 11, application_id: 1, prompt_text: 'What would you do here?', word_limit: 150, limit_kind: 'max' };

test('interview prompt carries the draft, its gaps and the library', () => {
  const p = buildInterviewPrompt({
    docs: [doc],
    app,
    drafts: [{ prompt, text: 'Draft text.', output: { segments: [], gaps: ['No plan for the residency time'], notes: '', missing_content: true } }],
  });
  assert.match(p, /<prompt id=11>\nWhat would you do here\?/);
  assert.match(p, /<draft_answer>\nDraft text\.\n<\/draft_answer>/);
  assert.match(p, /flagged as missing content/);
  assert.match(p, /- No plan for the residency time/);
  assert.match(p, /<document id=7/);
});

test('normalizeInterview drops questions for unknown prompts and caps the list', () => {
  const raw = {
    intro: 'This application is missing some content.',
    questions: [
      { prompt_id: 11, question: ' What would you do? ', why: 'plan' },
      { prompt_id: 99, question: 'Other app?', why: '' },
      { prompt_id: 11, question: '', why: '' },
      ...Array.from({ length: 10 }, (_, i) => ({ prompt_id: 11, question: `Q${i}`, why: '' })),
    ],
  };
  const r = normalizeInterview(raw, [11]);
  assert.equal(r.questions[0].question, 'What would you do?');
  assert.ok(r.questions.every((q) => q.prompt_id === 11));
  assert.equal(r.questions.length, 7);
  assert.match(normalizeInterview({ questions: [] }, [11]).intro, /missing some content/);
});
