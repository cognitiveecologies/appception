import type { Application, Doc, GenerationOutput, Prompt } from '../shared/types.ts';
import { askStructured } from './claude.ts';
import { docBlock, projectLines } from './prompt.ts';

export const INTERVIEW_SYSTEM_PROMPT = `You interview a writer to fill in what is missing from an application they are assembling out of their own past writing.

You are given the writer's library, the application's prompts, and for each prompt what the draft answer could not cover. Your job is to ask the few questions whose answers would let the missing content be written from the writer's own words.

Rules:
1. Ask only about content that is actually missing. If the library already covers something, do not ask about it. If a gap is minor, skip it.
2. Ask 3 to 7 questions in total, fewer if fewer are needed. Put the most important first. Each question belongs to one prompt (prompt_id).
3. Make each question specific to this application and this gap, and easy to answer aloud: ask for a concrete plan, a scene, a decision, a reason, a number or a name, not for a general reflection. Prefer "What would you actually do in the first two weeks?" over "What are your goals?". One question at a time; no compound questions; at most two sentences.
4. Never suggest an answer, flatter the writer, or put words in their mouth. Do not invent anything about them.
5. "why" is one short sentence telling the writer what gap the question fills and which prompt it is for, in plain words.
6. "intro" is one or two sentences, honest and plain, saying what is missing overall. It must begin with "This application is missing some content."`;

export const INTERVIEW_SCHEMA = {
  type: 'object',
  properties: {
    intro: { type: 'string' },
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          prompt_id: { type: 'integer' },
          question: { type: 'string' },
          why: { type: 'string' },
        },
        required: ['prompt_id', 'question', 'why'],
        additionalProperties: false,
      },
    },
  },
  required: ['intro', 'questions'],
  additionalProperties: false,
};

export interface InterviewQuestion {
  prompt_id: number;
  question: string;
  why: string;
}

export interface Interview {
  intro: string;
  questions: InterviewQuestion[];
}

export interface DraftState {
  prompt: Prompt;
  output?: GenerationOutput;
  text?: string;
}

export function buildInterviewPrompt(args: { docs: Doc[]; app: Application; drafts: DraftState[] }): string {
  const { docs, app, drafts } = args;
  const items = drafts.map(({ prompt, output, text }) => {
    const lines = [
      `<prompt id=${prompt.id}>`,
      prompt.prompt_text.trim(),
      prompt.word_limit ? `${prompt.limit_kind === 'max' ? 'Maximum' : 'Target'} length: ${prompt.word_limit} words.` : '',
      text ? `<draft_answer>\n${text}\n</draft_answer>` : 'No draft yet.',
      output?.missing_content ? 'The draft is flagged as missing content.' : '',
      output?.gaps.length ? `<gaps>\n${output.gaps.map((g) => `- ${g}`).join('\n')}\n</gaps>` : '',
      `</prompt>`,
    ];
    return lines.filter(Boolean).join('\n');
  });
  return [
    `<library>\n${docs.map((d) => docBlock(d, app.earlier_projects)).join('\n\n')}\n</library>`,
    `<application>\nname: ${app.name}\n${app.org ? `organization: ${app.org}\n` : ''}${projectLines(app)}${app.vibe_notes ? `context / desired vibe: ${app.vibe_notes}\n` : ''}</application>`,
    `<prompts>\n${items.join('\n\n')}\n</prompts>`,
    'Write the interview now.',
  ].join('\n\n');
}

/** Keeps only questions for real prompts, trimmed, capped at seven. */
export function normalizeInterview(raw: any, promptIds: number[]): Interview {
  const questions: InterviewQuestion[] = (Array.isArray(raw.questions) ? raw.questions : [])
    .map((q: any) => ({
      prompt_id: Number(q.prompt_id),
      question: String(q.question ?? '').trim(),
      why: String(q.why ?? '').trim(),
    }))
    .filter((q: InterviewQuestion) => q.question && promptIds.includes(q.prompt_id))
    .slice(0, 7);
  return { intro: String(raw.intro ?? '').trim() || 'This application is missing some content.', questions };
}

export async function makeInterview(args: { docs: Doc[]; app: Application; drafts: DraftState[] }): Promise<Interview> {
  const raw = await askStructured(
    INTERVIEW_SYSTEM_PROMPT,
    INTERVIEW_SCHEMA,
    buildInterviewPrompt(args),
    (o) => {
      if (!Array.isArray(o.questions)) throw new Error('Claude did not return the expected structure.');
    },
    4 * 60_000,
  );
  const interview = normalizeInterview(raw, args.drafts.map((d) => d.prompt.id));
  if (interview.questions.length === 0) throw new Error("Claude didn't come up with any questions. Try again.");
  return interview;
}
