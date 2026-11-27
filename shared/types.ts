/**
 * verbatim: copied exactly from a library document. glue: an altered library passage or connective words.
 * new: a sentence the model wrote (a thesis or a transition only; writing applications, never CVs).
 */
export type SegmentKind = 'verbatim' | 'glue' | 'new' | 'gap';

export interface Segment {
  text: string;
  source_doc_id: number | null;
  kind: SegmentKind;
  new_paragraph: boolean;
  /** Start on a new line (no blank line). CV mode only. */
  line_break?: boolean;
}

export interface GenerationOutput {
  segments: Segment[];
  gaps: string[];
  notes: string;
  /** True when a substantial part of what the prompt asks for isn't in the library. */
  missing_content?: boolean;
}

export type Kind = 'writing' | 'cv';

export interface Doc {
  id: number;
  kind: Kind;
  /** Which past application this came from (set by application import). */
  application: string;
  /** Which project of the writer's this piece is about. */
  project: string;
  title: string;
  type: string;
  audience: string;
  written_at: string;
  outcome: string;
  source_prompt: string;
  source_word_limit: number | null;
  body: string;
  created_at: string;
}

export interface Prompt {
  id: number;
  application_id: number;
  prompt_text: string;
  word_limit: number | null;
  limit_kind: 'max' | 'target';
}

export interface Generation {
  id: number;
  prompt_id: number;
  output: GenerationOutput;
  text: string;
  word_count: number;
  verbatim_pct: number;
  instruction: string;
  created_at: string;
}

export interface Application {
  id: number;
  kind: Kind;
  name: string;
  org: string;
  /** The project being applied with; scopes the library to that project's writing. */
  project: string;
  /** Earlier versions of `project`, nearest first. Filled in by the server, not stored on the row. */
  earlier_projects?: string[];
  deadline: string;
  vibe_notes: string;
  created_at: string;
}
