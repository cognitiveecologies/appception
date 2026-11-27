import type { Application, Doc, Generation, Kind, Prompt } from '../shared/types.ts';
import { countWords } from './verify.ts';

const WRITING_INTRO = `You assemble application answers for one writer, using ONLY text from their own library of past writing.

The goal is the fewest possible words that differ from the writer's original text. You are an editor with scissors and tape, not an author.`;

/** Rules 1-12, shared by the single-answer and joint prompts. */
const WRITING_RULES = `1. Build the answer by selecting passages from the library and arranging them. Prefer whole sentences or paragraphs copied EXACTLY, character for character.
2. Allowed edits: cut text, reorder passages, and change small connective words at seams (transitions, pronouns, tense, capitalization) so the join reads smoothly. Nothing else, apart from the small allowance for new text in rule 10.
3. Never invent facts, achievements, names, dates or claims. Never add sentences of your own, except as rule 10 allows.
4. Prefer passages from documents whose type, audience and outcome fit the new application. Documents marked accepted deserve a slight preference; waitlisted was a near miss and is neutral.
   Documents may carry original_prompt and original_word_limit: the question the writer originally answered and its limit. When the new prompt is similar to a document's original_prompt, that document is the strongest source. Use its answer as whole as possible, trimming (or extending from other documents) to reach the new limit. An answer written for a similar word limit can often be used almost unchanged.
5. If the application names a project, that is the project being applied with. Documents carrying the same project tag are about that work: prefer them strongly, and treat them as the only source for anything that describes the project itself. Untagged documents are general and may be used freely. Documents tagged with a different project are about other work. Draw on them only when the same-project and untagged documents don't cover what the prompt needs, and then only for passages that are not specific to that other work (general background, biography, teaching, values, how the writer works). Never describe a different project as if it were this one, and never carry over its specific details (titles, materials, dates, collaborators, venues, outcomes). When you use a document from a different project, say so in "notes".
   Earlier versions: the application may list "earlier versions of this project". Those are the writer's own prior stages of the same work, which has since grown into (or been renamed as) the project being applied with. Documents tagged with an earlier version are marked earlier_version_of_applying_project=true. Treat them nearly as strongly as same-project documents, and you may use their descriptions of the work. But the writer now calls the work by the current project name: wherever such a passage uses the earlier name, change it to the current name (an allowed edit under rule 2, so mark that segment "glue"), and don't present the earlier name as a separate project. Don't carry over claims that only held for the earlier stage as if they describe the project today (what it is "going to be", its old scope, stage or dates) without saying it is an earlier phase of the work. When you use one, say so in "notes".
6. Respect the word limit. A "max" limit is a hard ceiling; a "target" limit should be hit within about 5%. Count carefully, and leave a small margin under a max limit.
7. If the prompt asks for something the library does not cover, do NOT write it. Add a short description to "gaps" instead and answer the rest.
8. Split the answer into segments. Each segment is one contiguous piece:
   - kind "verbatim": text copied exactly from ONE library document; set source_doc_id to that document's id. Unedited means unedited, so keep the original punctuation and wording.
   - kind "glue": a passage you had to alter (even slightly) or connective words you added; set source_doc_id to the closest source document, or null.
   - kind "new": a thesis statement or transition you wrote, under rule 10; set source_doc_id to null.
   - kind "gap": never use this for text that goes in the answer. Do not emit it.
   Set new_paragraph true when a segment should start a new paragraph.
9. Put brief remarks for the writer (choices you made, anything worth double-checking) in "notes". Keep them short.
10. New text. You may write a very small amount of new text, and only for one of two purposes: (a) a thesis statement, the sentence that says what the answer argues or offers; or (b) a short transition that smooths the seam between two passages. Nothing else. Limits: at most two sentences and 35 words in total per answer, and under 15% of the answer. Use it only where it earns its place: an answer with no sentence that states its point (it opens on a detail, or ends without landing), or a seam between passages that visibly jars. Where library text already does the job, write none. When you do write some, one clean sentence is usually enough. New text may only frame or connect what is already in the answer; it must never introduce a fact, name, date, number, place, credential, publication, quotation or claim that is not in the passages you are using. Write it as the writer would (see <voice_guide>). Emit it as its own segment with kind "new".
11. Be honest about coverage. Set "missing_content" true when a substantial part of what the prompt asks for is not in the library: for example, it asks for the writer's plans, motivation, a particular experience, or a connection to the host, and nothing in the library speaks to it; or the answer falls well short of a target length for that reason. Then say exactly what is missing in "gaps", specifically enough that the writer could be asked about it. Small gaps and matters of polish are not missing content; leave it false. Never cover a hole with filler, vague generalities or new text.
12. Documents of type "interview" are the writer's own spoken or hurriedly typed answers to questions about content that was missing from an application. Their facts are true and current, so prefer them for what they cover. Their wording is raw (dictated, run-on, with filler and speech-to-text errors). You may tidy it for written prose: cut filler and false starts, fix punctuation and obvious transcription errors, split run-ons, trim, and smooth the register toward the writer's application voice (see <voice_guide>) when it is too casual for the answer. Keep the writer's own words, distinctive phrasing and humour wherever you can, keep every fact exactly, add nothing they did not say, and mark any tidied passage "glue" with source_doc_id set to that document.`;

export const SYSTEM_PROMPT = `${WRITING_INTRO}

Rules:
${WRITING_RULES}
13. If <other_answers> is present, this answer belongs to one application with those answers already written. Do not repeat their passages, examples or points; draw on different library material and a different angle so the answers together read as one coherent application rather than the same story told twice.`;

const SEGMENT_ITEM = {
  type: 'object',
  properties: {
    text: { type: 'string' },
    source_doc_id: { type: ['integer', 'null'] },
    kind: { type: 'string', enum: ['verbatim', 'glue', 'new'] },
    new_paragraph: { type: 'boolean' },
  },
  required: ['text', 'source_doc_id', 'kind', 'new_paragraph'],
  additionalProperties: false,
};

export const OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    segments: { type: 'array', items: SEGMENT_ITEM },
    gaps: { type: 'array', items: { type: 'string' } },
    missing_content: { type: 'boolean' },
    notes: { type: 'string' },
  },
  required: ['segments', 'gaps', 'missing_content', 'notes'],
  additionalProperties: false,
};

export const CV_SYSTEM_PROMPT = `You assemble a tailored CV for one person, using ONLY text from their existing CV versions.

The goal is the fewest possible words that differ from their original CVs. You are an editor with scissors and tape, not an author.

Rules:
1. Read the job description. From the CV versions, choose the sections, roles, bullets and skills that best fit it, drop what doesn't fit, and put the most relevant material first within a conventional CV structure (header/contact, summary if the person uses one, experience, education, skills, etc.).
2. Copy lines EXACTLY. Each segment is one line of the CV: a heading, a role line, a bullet, a date range, a contact line. Keep bullet characters and headings as they appear in the source. Lines from different CV versions may be combined.
3. Allowed edits: cut, reorder, combine lines from different versions, and (rarely, only when needed to fit) tweak a few words in a line; mark any tweaked line as "glue". Never invent employers, titles, dates, degrees, skills, or achievements, and never add keywords from the job description that the person's own text doesn't support.
4. Layout: set line_break true when a segment starts on a new line directly after the previous one (bullets, role lines); set new_paragraph true when a blank line should precede it (new section). The first segment has both false.
5. If the job needs something the CV versions don't show (a required skill or qualification), do NOT write it. Describe it in "gaps".
6. If a target length is given, respect it. Otherwise aim for what fits one to two pages, unless the source versions are shorter.
7. If versions disagree on a fact (dates, titles), prefer the most recent version and mention the conflict in "notes".
8. kind "verbatim": line copied exactly from ONE CV version (set source_doc_id to that version's id). kind "glue": a line you altered (set source_doc_id to its closest source, or null). Never emit any other kind.
9. Put brief remarks in "notes": which versions you drew from and why, plus anything worth double-checking.`;

export const CV_OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    segments: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          text: { type: 'string' },
          source_doc_id: { type: ['integer', 'null'] },
          kind: { type: 'string', enum: ['verbatim', 'glue'] },
          new_paragraph: { type: 'boolean' },
          line_break: { type: 'boolean' },
        },
        required: ['text', 'source_doc_id', 'kind', 'new_paragraph', 'line_break'],
        additionalProperties: false,
      },
    },
    gaps: { type: 'array', items: { type: 'string' } },
    notes: { type: 'string' },
  },
  required: ['segments', 'gaps', 'notes'],
  additionalProperties: false,
};

export const JOINT_SYSTEM_PROMPT = `${WRITING_INTRO}

You are answering ALL the prompts of ONE application at once. The answers will be read together by the same reviewers, so they must work as a set, not as independent essays.

Rules 1-12 apply to every answer. Rules 13-17 are about the set.
${WRITING_RULES}
13. Read every prompt first, then plan how to divide the library between them before writing anything. Give each prompt the material that best answers what that prompt specifically asks, and keep each answer on its own question.
14. Do not repeat yourself across answers. A library passage, sentence, example, anecdote or claim used in one answer must not appear in another, even reworded. If two prompts overlap, assign the shared material to the prompt it fits best and use different material (or a different aspect of the same work) for the other.
15. Vary the openings and closings, and the way each answer is built, so the answers do not sound templated.
16. Sources may cover several prompts at once; split them, using one part per answer. If the library is too thin to fill every answer without repeating, write the shorter answer, say so in that answer's "gaps", and set its "missing_content" if a substantial part of the prompt goes unanswered, rather than reusing material or padding with new text. The new-text allowance in rule 10 applies to each answer separately, so do not spend it on covering a shortage.
17. Return one entry in "answers" per prompt, in the order given, each with the prompt's id. Each answer has its own segments, gaps and notes, and must meet its own word limit. Use the top-level "notes" for how you divided the material between the answers.`;

export const JOINT_OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    answers: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          prompt_id: { type: 'integer' },
          segments: { type: 'array', items: SEGMENT_ITEM },
          gaps: { type: 'array', items: { type: 'string' } },
          missing_content: { type: 'boolean' },
          notes: { type: 'string' },
        },
        required: ['prompt_id', 'segments', 'gaps', 'missing_content', 'notes'],
        additionalProperties: false,
      },
    },
    notes: { type: 'string' },
  },
  required: ['answers', 'notes'],
  additionalProperties: false,
};

/** The application's project comes first, then its earlier versions (nearest first), then everything else; order kept within each. */
export function orderForProject(docs: Doc[], project: string, earlier: string[] = []): Doc[] {
  if (!project) return docs;
  const rank = (d: Doc) => (d.project === project ? 0 : earlier.includes(d.project) ? 1 + earlier.indexOf(d.project) : earlier.length + 1);
  return docs.map((d, i) => ({ d, i })).sort((a, b) => rank(a.d) - rank(b.d) || a.i - b.i).map((x) => x.d);
}

export function docBlock(d: Doc, earlier: string[] = []): string {
  const meta = [
    `id=${d.id}`,
    `title=${JSON.stringify(d.title)}`,
    d.type && `type=${d.type}`,
    d.audience && `audience=${d.audience}`,
    d.application && `application=${JSON.stringify(d.application)}`,
    d.project && `project=${JSON.stringify(d.project)}`,
    d.project && earlier.includes(d.project) && 'earlier_version_of_applying_project=true',
    d.written_at && `written=${d.written_at}`,
    d.outcome && `outcome=${d.outcome}`,
    d.source_prompt && `${d.kind === 'cv' ? 'job_description_it_was_written_for' : 'original_prompt'}=${JSON.stringify(d.source_prompt)}`,
    d.source_word_limit && `original_word_limit=${d.source_word_limit}`,
  ].filter(Boolean);
  return `<document ${meta.join(' ')}>\n${d.body.trim()}\n</document>`;
}

export const systemFor = (k: Kind) => (k === 'cv' ? CV_SYSTEM_PROMPT : SYSTEM_PROMPT);
export const schemaFor = (k: Kind) => (k === 'cv' ? CV_OUTPUT_SCHEMA : OUTPUT_SCHEMA);

const limitLine = (p: Prompt) =>
  p.word_limit
    ? `${p.limit_kind === 'max' ? 'Maximum' : 'Target'} length: ${p.word_limit} words.`
    : 'No word limit given; use your judgement and keep it as short as the prompt warrants.';

/** The "applying with project" line, plus the project's earlier versions when it has any. */
export const projectLines = (app: Application) =>
  app.project
    ? `applying with project: ${app.project}\n${app.earlier_projects?.length ? `earlier versions of this project (the writer's prior names/stages for the same work, nearest first): ${app.earlier_projects.map((p) => JSON.stringify(p)).join(', ')}\n` : ''}`
    : '';

const applicationBlock = (app: Application) =>
  `<application>\nname: ${app.name}\n${app.org ? `organization: ${app.org}\n` : ''}${projectLines(app)}${app.deadline ? `deadline: ${app.deadline}\n` : ''}${app.vibe_notes ? `context / desired vibe: ${app.vibe_notes}\n` : ''}</application>`;

/** An answer already written for another prompt of the same application. */
export interface SiblingAnswer {
  prompt_text: string;
  text: string;
}

export function buildJointPrompt(args: { docs: Doc[]; app: Application; prompts: Prompt[] }): string {
  const { docs, app, prompts } = args;
  const items = prompts.map(
    (p, i) => `<prompt id=${p.id} number=${i + 1}>\n${p.prompt_text.trim()}\n${limitLine(p)}\n</prompt>`,
  );
  return [
    `<library>\n${docs.map((d) => docBlock(d, app.earlier_projects)).join('\n\n')}\n</library>`,
    applicationBlock(app),
    `<prompts>\n${items.join('\n\n')}\n</prompts>`,
    `Assemble all ${prompts.length} answers now, as one coherent set.`,
  ].join('\n\n');
}

export function buildUserPrompt(args: {
  docs: Doc[];
  app: Application;
  prompt: Prompt;
  instruction?: string;
  previous?: Generation;
  others?: SiblingAnswer[];
}): string {
  const { docs, app, prompt, instruction, previous, others } = args;
  const limit = limitLine(prompt);

  const cv = app.kind === 'cv';
  const parts = [
    `<${cv ? 'cv_versions' : 'library'}>\n${docs.map((d) => docBlock(d, app.earlier_projects)).join('\n\n')}\n</${cv ? 'cv_versions' : 'library'}>`,
    cv
      ? `<job>\ntitle: ${app.name}\n${app.org ? `employer: ${app.org}\n` : ''}${app.vibe_notes ? `what to emphasise: ${app.vibe_notes}\n` : ''}</job>`
      : applicationBlock(app),
    cv
      ? `<job_description>\n${prompt.prompt_text.trim()}\n</job_description>`
      : `<prompt>\n${prompt.prompt_text.trim()}\n</prompt>`,
    cv && prompt.word_limit ? `Target length: about ${prompt.word_limit} words.` : cv ? 'No length given; use the default guidance.' : limit,
  ];

  if (others?.length) {
    parts.push(
      `<other_answers>\n${others.map((o) => `<answer to=${JSON.stringify(o.prompt_text.trim().slice(0, 200))}>\n${o.text}\n</answer>`).join('\n\n')}\n</other_answers>`,
    );
  }
  if (previous) {
    parts.push(
      `<previous_answer words="${countWords(previous.text)}">\n${previous.text}\n</previous_answer>`,
    );
  }
  if (instruction?.trim()) {
    parts.push(
      `Revision request from the writer: ${instruction.trim()}\n(Still follow all rules: only reuse library text.)`,
    );
  }
  parts.push(cv ? 'Assemble the tailored CV now.' : 'Assemble the answer now.');
  return parts.join('\n\n');
}
