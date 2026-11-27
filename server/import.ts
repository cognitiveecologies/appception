import { askStructured } from './claude.ts';
import { countWords, normalize } from './verify.ts';

export const IMPORT_SYSTEM_PROMPT = `You split a pasted, completed application into its separate questions and the applicant's answers.

The user pastes a whole application (form text, prompts, word limits, and the answers the applicant wrote). Extract every distinct piece of writing the applicant produced.

Rules:
1. Copy the question and the answer EXACTLY as pasted, character for character, including paragraph breaks (use \\n). Do not fix typos, reword, summarise, or reorder. The answers are the applicant's own writing and must not change at all.
2. "question" is the prompt as the application worded it (without the word-limit note if that is a separate parenthetical, but keep the question's own text). If a piece of writing has no question (a cover letter, statement, bio), use its heading or label as the question, e.g. "Cover letter".
3. "word_limit" is the maximum number of words the application allows for that item, as an integer, taken from the pasted text (e.g. "250 words", "max 500", "no more than 100 words"). If the limit is given in characters or pages, or isn't stated, use null. Never guess a limit and never use the answer's own length as the limit.
4. Skip form boilerplate that isn't the applicant's writing: name/address/contact fields, instructions, eligibility text, deadlines, checkboxes, legal statements. Do not invent items.
5. Keep items in the order they appear. If one answer is split across the paste (e.g. pasted twice), include it once.
6. "type" is your best label for the item: one of "short answer", "cover letter", "artist statement", "bio", "project description", "resume", "other".
7. "application_name" and "organization" are your best read of the application's name and the organization from the pasted text, or empty strings if unclear. Never invent them.`;

export const IMPORT_SCHEMA = {
  type: 'object',
  properties: {
    application_name: { type: 'string' },
    organization: { type: 'string' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          question: { type: 'string' },
          word_limit: { type: ['integer', 'null'] },
          answer: { type: 'string' },
          type: { type: 'string' },
        },
        required: ['question', 'word_limit', 'answer', 'type'],
        additionalProperties: false,
      },
    },
  },
  required: ['application_name', 'organization', 'items'],
  additionalProperties: false,
};

export interface ExtractedItem {
  question: string;
  word_limit: number | null;
  answer: string;
  type: string;
  /** Answer text found verbatim (ignoring punctuation/whitespace differences) in the paste. */
  answer_verified: boolean;
  question_verified: boolean;
  answer_words: number;
}

export interface ExtractResult {
  application_name: string;
  organization: string;
  items: ExtractedItem[];
}

/** Marks each extracted piece as verified only if it really appears in the pasted text. */
export function verifyExtraction(pasted: string, raw: any): ExtractResult {
  const haystack = normalize(pasted);
  const has = (t: string) => {
    const n = normalize(t);
    return n.length > 0 && haystack.includes(n);
  };
  const items: ExtractedItem[] = (Array.isArray(raw.items) ? raw.items : [])
    .map((i: any) => ({
      question: String(i.question ?? '').trim(),
      word_limit: Number.isInteger(i.word_limit) && i.word_limit > 0 ? i.word_limit : null,
      answer: String(i.answer ?? '').trim(),
      type: String(i.type ?? '').trim(),
    }))
    .filter((i: { answer: string }) => i.answer)
    .map((i: Omit<ExtractedItem, 'answer_verified' | 'question_verified' | 'answer_words'>) => ({
      ...i,
      answer_verified: has(i.answer),
      question_verified: has(i.question),
      answer_words: countWords(i.answer),
    }));
  return {
    application_name: String(raw.application_name ?? '').trim(),
    organization: String(raw.organization ?? '').trim(),
    items,
  };
}

export async function extractApplication(pasted: string): Promise<ExtractResult> {
  const raw = await askStructured(
    IMPORT_SYSTEM_PROMPT,
    IMPORT_SCHEMA,
    `<pasted_application>\n${pasted.trim()}\n</pasted_application>\n\nExtract the items now.`,
    (o) => {
      if (!Array.isArray(o.items)) throw new Error('Claude did not return the expected structure.');
    },
    10 * 60_000,
  );
  return verifyExtraction(pasted, raw);
}
