import type { Segment } from './types.ts';

/** Newly written text is a small allowance: at most this many words, and at most this share of the answer. */
export const NEW_TEXT_MAX_WORDS = 35;
export const NEW_TEXT_MAX_SHARE = 0.15;

const words = (t: string) => (t.trim().match(/\S+/g) ?? []).length;

export function newTextStats(segments: Segment[]): { words: number; share: number; over: boolean } {
  let total = 0;
  let fresh = 0;
  for (const seg of segments) {
    const n = words(seg.text);
    total += n;
    if (seg.kind === 'new') fresh += n;
  }
  const share = total === 0 ? 0 : fresh / total;
  return { words: fresh, share, over: fresh > NEW_TEXT_MAX_WORDS || share > NEW_TEXT_MAX_SHARE };
}
