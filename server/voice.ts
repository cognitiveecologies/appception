import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * An optional voice skill: a SKILL.md that describes how the writer sounds in applications.
 * Set APPCEPTION_VOICE_SKILL to its path, or put it at skills/voice/SKILL.md. Without one,
 * Appception still works; new text just isn't steered toward a described voice.
 * skills/example-voice/SKILL.md is a template for writing your own.
 */
export const VOICE_SKILL_PATH =
  process.env.APPCEPTION_VOICE_SKILL ?? fileURLToPath(new URL('../skills/voice/SKILL.md', import.meta.url));

let cached: string | undefined;

/** A skill file's instructions without its frontmatter, or '' if the file isn't there. */
export function loadVoiceGuide(path: string): string {
  return existsSync(path) ? stripFrontmatter(readFileSync(path, 'utf8')).trim() : '';
}

/** The configured voice skill, read once. */
export function voiceGuide(): string {
  if (cached === undefined) cached = loadVoiceGuide(VOICE_SKILL_PATH);
  return cached;
}

export function stripFrontmatter(md: string): string {
  return md.replace(/^---\n[\s\S]*?\n---\n/, '');
}

/** Appends the voice guide to a writing system prompt, for the little new text the model may write. */
export function withVoice(system: string, guide: string = voiceGuide()): string {
  return guide ? `${system}\n\n<voice_guide>\nThis describes how the writer sounds in applications. Use it for any new text you write (rule 10) and for the small edits at seams, so they are indistinguishable from the writer's own sentences.\n\n${guide}\n</voice_guide>` : system;
}
