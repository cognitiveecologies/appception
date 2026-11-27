import { askStructured } from './claude.ts';
import { normalize } from './verify.ts';

export const SPLIT_SYSTEM_PROMPT = `You split a pasted block of application questions into the separate prompts the applicant must answer.

Rules:
1. Copy each prompt EXACTLY as pasted, character for character. Do not reword, summarise or fix typos. Keep any sub-questions that belong to the same prompt together in one item.
2. "word_limit" is the number of words the application allows for that prompt, as an integer, taken from the pasted text (e.g. "250 words", "max 500", "no more than 100 words"). If the limit is in characters or pages, or is not stated, use null. Never guess.
3. "limit_kind" is "max" for a ceiling ("up to", "maximum", "no more than", or an unqualified limit) and "target" only when the text asks for roughly that length ("about 300 words", "approximately").
4. Leave out the word-limit note itself from prompt_text when it is a separate parenthetical, but keep the question's own text.
5. Skip form boilerplate that is not a prompt to answer: contact fields, instructions about formatting or submission, eligibility text, deadlines, legal statements. Do not invent prompts.
6. Keep prompts in the order they appear.`;

export const SPLIT_SCHEMA = {
  type: 'object',
  properties: {
    prompts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          prompt_text: { type: 'string' },
          word_limit: { type: ['integer', 'null'] },
          limit_kind: { type: 'string', enum: ['max', 'target'] },
        },
        required: ['prompt_text', 'word_limit', 'limit_kind'],
        additionalProperties: false,
      },
    },
  },
  required: ['prompts'],
  additionalProperties: false,
};

export interface SplitPrompt {
  prompt_text: string;
  word_limit: number | null;
  limit_kind: 'max' | 'target';
  /** Prompt text found verbatim (ignoring punctuation/whitespace differences) in the paste. */
  verified: boolean;
}

export function normalizeSplit(pasted: string, raw: any): SplitPrompt[] {
  const haystack = normalize(pasted);
  return (Array.isArray(raw.prompts) ? raw.prompts : [])
    .map((p: any) => {
      const text = String(p.prompt_text ?? '').trim();
      const n = normalize(text);
      return {
        prompt_text: text,
        word_limit: Number.isInteger(p.word_limit) && p.word_limit > 0 ? p.word_limit : null,
        limit_kind: p.limit_kind === 'target' ? 'target' : 'max',
        verified: n.length > 0 && haystack.includes(n),
      } as SplitPrompt;
    })
    .filter((p: SplitPrompt) => p.prompt_text);
}

export async function splitPrompts(pasted: string): Promise<SplitPrompt[]> {
  const raw = await askStructured(
    SPLIT_SYSTEM_PROMPT,
    SPLIT_SCHEMA,
    `<pasted_questions>\n${pasted.trim()}\n</pasted_questions>\n\nSplit them now.`,
    (o) => {
      if (!Array.isArray(o.prompts)) throw new Error('Claude did not return the expected structure.');
    },
    3 * 60_000,
  );
  return normalizeSplit(pasted, raw);
}
