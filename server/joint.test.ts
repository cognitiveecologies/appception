import test from 'node:test';
import assert from 'node:assert/strict';
import { buildJointPrompt, buildUserPrompt, orderForProject, JOINT_OUTPUT_SCHEMA, JOINT_SYSTEM_PROMPT, SYSTEM_PROMPT } from './prompt.ts';
import { normalizeSplit } from './split.ts';
import type { Application, Doc, Prompt } from '../shared/types.ts';

const doc: Doc = {
  id: 7, kind: 'writing', application: '', project: '', title: 'Statement', type: '', audience: '', written_at: '', outcome: '',
  source_prompt: '', source_word_limit: null, body: 'I make quilts.', created_at: '',
};
const app: Application = { id: 1, kind: 'writing', name: 'Residency', org: 'Tidewater', project: '', deadline: '', vibe_notes: '', created_at: '' };
const prompt = (id: number, text: string, limit: number | null): Prompt => ({ id, application_id: 1, prompt_text: text, word_limit: limit, limit_kind: 'max' });

test('joint prompt lists every prompt with its id and limit, in order', () => {
  const out = buildJointPrompt({ docs: [doc], app, prompts: [prompt(11, 'Why us?', 150), prompt(12, 'Describe your work.', null)] });
  assert.match(out, /<prompt id=11 number=1>\nWhy us\?\nMaximum length: 150 words\./);
  assert.match(out, /<prompt id=12 number=2>\nDescribe your work\.\nNo word limit given/);
  assert.ok(out.indexOf('id=11') < out.indexOf('id=12'));
  assert.match(out, /Assemble all 2 answers/);
});

test('joint system prompt keeps the shared rules and adds the no-repetition rules', () => {
  for (const rule of ['ONLY text from their own library', '7. If the prompt asks for something', '10. New text.', '11. Be honest about coverage', '14. Do not repeat yourself']) {
    assert.ok(JOINT_SYSTEM_PROMPT.includes(rule), rule);
  }
  assert.ok(!SYSTEM_PROMPT.includes('14. Do not repeat yourself'));
});

test('joint schema requires an id per answer', () => {
  assert.deepEqual(JOINT_OUTPUT_SCHEMA.properties.answers.items.required, ['prompt_id', 'segments', 'gaps', 'missing_content', 'notes']);
});

test('single-answer prompt includes sibling answers only when there are some', () => {
  const base = { docs: [doc], app, prompt: prompt(1, 'Q', null) };
  assert.ok(!buildUserPrompt(base).includes('<other_answers>'));
  const withOthers = buildUserPrompt({ ...base, others: [{ prompt_text: 'Why us?', text: 'Because quilts.' }] });
  assert.match(withOthers, /<other_answers>\n<answer to="Why us\?">\nBecause quilts\.\n<\/answer>/);
});

test('normalizeSplit cleans limits and flags text not found in the paste', () => {
  const pasted = '1. Why do you want this residency? (250 words)\n2. Describe your practice. About 300 words.';
  const r = normalizeSplit(pasted, {
    prompts: [
      { prompt_text: 'Why do you want this residency?', word_limit: 250, limit_kind: 'max' },
      { prompt_text: 'Describe your practice.', word_limit: 300, limit_kind: 'target' },
      { prompt_text: 'Invented question', word_limit: -5, limit_kind: 'weird' },
      { prompt_text: '  ', word_limit: null, limit_kind: 'max' },
    ],
  });
  assert.equal(r.length, 3);
  assert.deepEqual(r.map((p) => p.verified), [true, true, false]);
  assert.deepEqual(r.map((p) => p.word_limit), [250, 300, null]);
  assert.deepEqual(r.map((p) => p.limit_kind), ['max', 'target', 'max']);
});

test('orderForProject keeps every document, same-project first', () => {
  const d = (id: number, project: string): Doc => ({ ...doc, id, project });
  const all = [d(1, 'Nets'), d(2, ''), d(3, 'Harbour'), d(4, 'Nets')];
  assert.deepEqual(orderForProject(all, 'Nets').map((x) => x.id), [1, 4, 2, 3]);
  assert.deepEqual(orderForProject(all, '').map((x) => x.id), [1, 2, 3, 4]);
});

test('orderForProject puts earlier versions after the project, nearest first', () => {
  const d = (id: number, project: string): Doc => ({ ...doc, id, project });
  const all = [d(1, 'Other'), d(2, 'Salt Marsh'), d(3, 'Tide Tables'), d(4, 'Shoreline'), d(5, '')];
  assert.deepEqual(orderForProject(all, 'Tide Tables', ['Salt Marsh', 'Shoreline']).map((x) => x.id), [3, 2, 4, 1, 5]);
});

test('earlier versions are flagged on documents and listed in the application', () => {
  const wild: Doc = { ...doc, id: 9, project: 'Salt Marsh', body: 'Salt Marsh is a walk.' };
  const atlas: Application = { ...app, project: 'Tide Tables', earlier_projects: ['Salt Marsh'] };
  const out = buildUserPrompt({ docs: [wild], app: atlas, prompt: prompt(1, 'Describe it.', 100) });
  assert.match(out, /<document [^>]*earlier_version_of_applying_project=true>/);
  assert.match(out, /earlier versions of this project[^\n]*"Salt Marsh"/);
  assert.ok(SYSTEM_PROMPT.includes('Earlier versions:'));
  // Unlinked projects get neither.
  const plain = buildUserPrompt({ docs: [wild], app: { ...app, project: 'Tide Tables' }, prompt: prompt(1, 'x', 100) });
  assert.ok(!plain.includes('earlier_version_of_applying_project') && !plain.includes('earlier versions of this project'));
});
