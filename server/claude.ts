import { DATA_DIR } from './paths.ts';
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { GenerationOutput, Kind } from '../shared/types.ts';
import { JOINT_OUTPUT_SCHEMA, JOINT_SYSTEM_PROMPT, schemaFor, systemFor } from './prompt.ts';
import { withVoice } from './voice.ts';

function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/**
 * CLAUDE_BIN, then PATH, then the usual install locations. As a last resort on macOS,
 * the newest copy bundled with the Claude desktop app, if there is one.
 */
export function findClaudeBin(): string | null {
  if (process.env.CLAUDE_BIN && existsSync(process.env.CLAUDE_BIN)) return process.env.CLAUDE_BIN;

  for (const dir of (process.env.PATH ?? '').split(':')) {
    const p = join(dir, 'claude');
    if (dir && existsSync(p)) return p;
  }
  for (const p of [join(homedir(), '.local/bin/claude'), join(homedir(), '.npm-global/bin/claude'), '/opt/homebrew/bin/claude', '/usr/local/bin/claude']) {
    if (existsSync(p)) return p;
  }

  if (process.platform !== 'darwin') return null;
  const root = join(homedir(), 'Library', 'Application Support', 'Claude', 'claude-code');
  if (existsSync(root)) {
    const versions = readdirSync(root).sort(compareVersions).reverse();
    for (const v of versions) {
      const p = join(root, v, 'claude.app/Contents/MacOS/claude');
      if (existsSync(p)) return p;
    }
  }
  return null;
}

const CWD = join(DATA_DIR, 'claude-cwd');

function run(bin: string, system: string, schema: object, userPrompt: string, timeoutMs: number): Promise<string> {
  mkdirSync(CWD, { recursive: true });
  const args = [
    '-p',
    '--output-format', 'json',
    '--json-schema', JSON.stringify(schema),
    '--tools', '',
    '--no-session-persistence',
    '--system-prompt', system,
  ];
  if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);

  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { cwd: CWD, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`Claude took longer than ${Math.round(timeoutMs / 1000)}s and was stopped.`));
    }, timeoutMs);
    child.stdout.on('data', (c) => (stdout += c));
    child.stderr.on('data', (c) => (stderr += c));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !stdout.trim()) reject(new Error(stderr.trim() || `claude exited with code ${code}`));
      else resolve(stdout);
    });
    child.stdin.end(userPrompt);
  });
}

function parseEnvelope(raw: string): any {
  const envelope = JSON.parse(raw);
  if (envelope.is_error) throw new Error(String(envelope.result ?? 'Claude returned an error'));
  let out = envelope.structured_output;
  if (!out && typeof envelope.result === 'string') {
    const m = envelope.result.match(/\{[\s\S]*\}/);
    if (m) out = JSON.parse(m[0]);
  }
  if (!out || typeof out !== 'object') throw new Error('Claude did not return the expected structure.');
  return out;
}

/** Calls the local claude CLI with a JSON schema; retries once on malformed output. */
export async function askStructured(
  system: string,
  schema: object,
  userPrompt: string,
  validate: (out: any) => void = () => {},
  timeoutMs = 5 * 60_000,
): Promise<any> {
  const bin = findClaudeBin();
  if (!bin) {
    throw new Error(
      'Could not find the Claude Code CLI. Install it, or set CLAUDE_BIN to its full path, then restart Appception.',
    );
  }
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const out = parseEnvelope(await run(bin, system, schema, userPrompt, timeoutMs));
      validate(out);
      return out;
    } catch (e) {
      lastErr = e;
      if (e instanceof Error && /longer than/.test(e.message)) break;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

export function toOutput(out: any): GenerationOutput {
  return {
    segments: out.segments.map((s: any) => ({
      text: String(s.text ?? ''),
      source_doc_id: typeof s.source_doc_id === 'number' ? s.source_doc_id : null,
      kind: s.kind === 'verbatim' ? 'verbatim' : s.kind === 'new' ? 'new' : 'glue',
      new_paragraph: Boolean(s.new_paragraph),
      line_break: Boolean(s.line_break),
    })),
    gaps: Array.isArray(out.gaps) ? out.gaps.map(String) : [],
    notes: String(out.notes ?? ''),
    missing_content: Boolean(out.missing_content),
  };
}

export async function askClaude(userPrompt: string, kind: Kind = 'writing'): Promise<GenerationOutput> {
  const system = kind === 'cv' ? systemFor(kind) : withVoice(systemFor(kind));
  const out = await askStructured(system, schemaFor(kind), userPrompt, (o) => {
    if (!Array.isArray(o.segments)) throw new Error('Claude did not return the expected structure.');
  });
  return toOutput(out);
}

/** Answers every prompt in one call so Claude can divide the library between them. Keyed by prompt id. */
export async function askJoint(userPrompt: string, promptIds: number[]): Promise<Map<number, GenerationOutput>> {
  const out = await askStructured(
    withVoice(JOINT_SYSTEM_PROMPT),
    JOINT_OUTPUT_SCHEMA,
    userPrompt,
    (o) => {
      const got = new Set((Array.isArray(o.answers) ? o.answers : []).map((a: any) => a?.prompt_id));
      if (!promptIds.every((id) => got.has(id))) throw new Error('Claude did not answer every prompt.');
      if (!o.answers.every((a: any) => Array.isArray(a.segments))) throw new Error('Claude did not return the expected structure.');
    },
    // Several answers in one response take proportionally longer.
    Math.max(5, 2 * promptIds.length) * 60_000,
  );
  const byId = new Map<number, GenerationOutput>();
  for (const a of out.answers) if (promptIds.includes(a.prompt_id) && !byId.has(a.prompt_id)) byId.set(a.prompt_id, toOutput(a));
  const overview = String(out.notes ?? '').trim();
  const first = byId.get(promptIds[0]);
  if (overview && first) first.notes = `Across all answers: ${overview}${first.notes ? `\n\n${first.notes}` : ''}`;
  return byId;
}
