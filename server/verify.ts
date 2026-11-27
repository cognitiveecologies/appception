import type { Doc, GenerationOutput, Segment } from '../shared/types.ts';

export function countWords(text: string): number {
  const m = text.trim().match(/\S+/g);
  return m ? m.length : 0;
}

export function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/[‘’‛]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, ' ')
    .replace(/[^\p{L}\p{N}\s']/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Downgrade "verbatim" segments that can't be found in their cited source doc. */
export function verifySegments(output: GenerationOutput, docs: Doc[]): GenerationOutput {
  const bodies = new Map(docs.map((d) => [d.id, normalize(d.body)]));
  const segments: Segment[] = output.segments.map((seg) => {
    if (seg.kind !== 'verbatim') return seg;
    const body = seg.source_doc_id == null ? undefined : bodies.get(seg.source_doc_id);
    if (body && body.includes(normalize(seg.text))) return seg;
    return { ...seg, kind: 'glue' };
  });
  return { ...output, segments };
}

export function joinSegments(segments: Segment[]): string {
  let out = '';
  segments.forEach((seg, i) => {
    if (i > 0) out += seg.new_paragraph ? '\n\n' : seg.line_break ? '\n' : ' ';
    out += seg.text.trim();
  });
  return out;
}

/** Share of words that sit inside verified-verbatim segments (0–100). */
export function verbatimPct(segments: Segment[]): number {
  let total = 0;
  let verbatim = 0;
  for (const seg of segments) {
    const n = countWords(seg.text);
    total += n;
    if (seg.kind === 'verbatim') verbatim += n;
  }
  return total === 0 ? 0 : Math.round((verbatim / total) * 1000) / 10;
}

export { NEW_TEXT_MAX_SHARE, NEW_TEXT_MAX_WORDS, newTextStats } from '../shared/newtext.ts';
