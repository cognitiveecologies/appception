import './env.ts';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { existsSync } from 'node:fs';
import { db } from './db.ts';
import { askClaude, askJoint, findClaudeBin } from './claude.ts';
import { earlierVersions, linkProblem, type ProjectLinks } from './lineage.ts';
import { buildJointPrompt, buildUserPrompt, orderForProject } from './prompt.ts';
import { countWords, joinSegments, verbatimPct, verifySegments } from './verify.ts';
import { extractApplication } from './import.ts';
import { splitPrompts } from './split.ts';
import { makeInterview } from './interview.ts';
import type { Application, Doc, Generation, GenerationOutput, Kind, Prompt } from '../shared/types.ts';

const app = express();
app.use(express.json({ limit: '10mb' }));

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const numOrNull = (v: unknown) => {
  const n = Number(v);
  return v === '' || v == null || !Number.isFinite(n) || n <= 0 ? null : Math.round(n);
};

// ---------- status ----------
app.get('/api/status', (_req, res) => {
  res.json({ claudeFound: findClaudeBin() !== null, claudeBin: findClaudeBin() });
});

// ---------- documents ----------
const docs = (kind: Kind = 'writing') =>
  db.prepare('SELECT * FROM documents WHERE kind = ? ORDER BY id DESC').all(kind) as unknown as Doc[];
const getDoc = (id: number) => db.prepare('SELECT * FROM documents WHERE id = ?').get(id) as unknown as Doc | undefined;

function writeDoc(id: number | null, b: any): Doc {
  const body = str(b.body).trim();
  if (!body) throw new Error('Body is required.');
  const vals = [
    str(b.title).trim() || body.slice(0, 50).replace(/\s+/g, ' '),
    str(b.application).trim(),
    str(b.project).trim(),
    str(b.type).trim(),
    str(b.audience).trim(),
    str(b.written_at).trim(),
    str(b.outcome).trim(),
    str(b.source_prompt).trim(),
    numOrNull(b.source_word_limit),
    body,
  ];
  if (id == null) {
    const r = db
      .prepare(
        'INSERT INTO documents (title,application,project,type,audience,written_at,outcome,source_prompt,source_word_limit,body,kind) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      )
      .run(...(vals as [string, string, string, string, string, string, string, string, number | null, string]), b.kind === 'cv' ? 'cv' : 'writing');
    return getDoc(Number(r.lastInsertRowid))!;
  }
  db.prepare(
    'UPDATE documents SET title=?,application=?,project=?,type=?,audience=?,written_at=?,outcome=?,source_prompt=?,source_word_limit=?,body=? WHERE id=?',
  ).run(...(vals as [string, string, string, string, string, string, string, string, number | null, string]), id);
  return getDoc(id)!;
}

app.get('/api/documents', (req, res) => res.json(docs(req.query.kind === 'cv' ? 'cv' : 'writing')));
app.post('/api/documents', (req, res) => {
  try {
    res.json(writeDoc(null, req.body));
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});
app.put('/api/documents/:id', (req, res) => {
  try {
    if (!getDoc(Number(req.params.id))) return void res.status(404).json({ error: 'Not found' });
    res.json(writeDoc(Number(req.params.id), req.body));
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});
app.delete('/api/documents/:id', (req, res) => {
  db.prepare('DELETE FROM documents WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// ---------- projects ----------
const projectLinks = (): ProjectLinks =>
  Object.fromEntries(
    (db.prepare('SELECT project, predecessor FROM project_links').all() as { project: string; predecessor: string }[]).map((r) => [r.project, r.predecessor]),
  );

/** Every project name in use (tagged on a piece or application, or named in a version link), with its piece count and version history. */
app.get('/api/projects', (_req, res) => {
  const links = projectLinks();
  const rows = db
    .prepare(
      `SELECT name, SUM(doc_count) AS doc_count FROM (
         SELECT project AS name, 1 AS doc_count FROM documents WHERE project <> ''
         UNION ALL
         SELECT project AS name, 0 AS doc_count FROM applications WHERE project <> ''
         UNION ALL
         SELECT project AS name, 0 AS doc_count FROM project_links
         UNION ALL
         SELECT predecessor AS name, 0 AS doc_count FROM project_links
       ) GROUP BY name ORDER BY name COLLATE NOCASE`,
    )
    .all() as { name: string; doc_count: number }[];
  res.json(rows.map((r) => ({ ...r, predecessor: links[r.name] ?? '', earlier: earlierVersions(r.name, links) })));
});

/** Everything written for one project: past library pieces and generated application answers. `earlier=1` also includes earlier versions of the project. */
app.get('/api/projects/entries', (req, res) => {
  const project = str(req.query.project).trim();
  if (!project) return void res.status(400).json({ error: 'Which project?' });
  const names = new Set([project, ...(req.query.earlier === '1' ? earlierVersions(project, projectLinks()) : [])]);
  const documents = docs('writing').filter((d) => names.has(d.project));
  const applications = (db.prepare("SELECT id, project FROM applications WHERE kind = 'writing' ORDER BY id DESC").all() as { id: number; project: string }[])
    .filter((a) => names.has(a.project))
    .map((a) => appDetail(a.id));
  res.json({ project, documents, applications });
});

/** Say that `project` is a newer version of `predecessor`. An empty predecessor removes the link. */
app.put('/api/projects/link', (req, res) => {
  const project = str(req.body?.project).trim();
  const predecessor = str(req.body?.predecessor).trim();
  if (!project) return void res.status(400).json({ error: 'Which project?' });
  if (!predecessor) {
    db.prepare('DELETE FROM project_links WHERE project = ?').run(project);
    return void res.json({ ok: true });
  }
  const problem = linkProblem(project, predecessor, projectLinks());
  if (problem) return void res.status(400).json({ error: problem });
  db.prepare('INSERT INTO project_links (project, predecessor) VALUES (?, ?) ON CONFLICT(project) DO UPDATE SET predecessor = excluded.predecessor').run(project, predecessor);
  res.json({ ok: true });
});

// ---------- import a whole past application ----------
app.post('/api/import/extract', async (req, res) => {
  const text = str(req.body?.text).trim();
  if (countWords(text) < 5) return void res.status(400).json({ error: 'Paste the application text first.' });
  try {
    res.json(await extractApplication(text));
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

app.post('/api/import/save', (req, res) => {
  const b = req.body ?? {};
  const items = (Array.isArray(b.items) ? b.items : []).filter((i: any) => str(i.answer).trim());
  if (items.length === 0) return void res.status(400).json({ error: 'Nothing to save.' });
  const appName = str(b.application).trim();
  const project = str(b.project).trim();
  try {
    db.exec('BEGIN');
    const created = items.map((i: any, n: number) => {
      const q = str(i.question).trim();
      return writeDoc(null, {
        kind: 'writing',
        title: `${appName ? appName + ' — ' : ''}${q ? q.replace(/\s+/g, ' ').slice(0, 70) : `Item ${n + 1}`}`,
        application: appName,
        project,
        type: i.type || 'short answer',
        audience: b.organization,
        written_at: b.written_at,
        outcome: b.outcome,
        source_prompt: q,
        source_word_limit: i.word_limit,
        body: i.answer,
      });
    });
    db.exec('COMMIT');
    res.json({ created: created.length });
  } catch (e) {
    db.exec('ROLLBACK');
    res.status(400).json({ error: (e as Error).message });
  }
});

// ---------- applications ----------
const getApp = (id: number) => {
  const row = db.prepare('SELECT * FROM applications WHERE id = ?').get(id) as unknown as Application | undefined;
  return row && { ...row, earlier_projects: row.project ? earlierVersions(row.project, projectLinks()) : [] };
};
const getPrompt = (id: number) => db.prepare('SELECT * FROM prompts WHERE id = ?').get(id) as unknown as Prompt | undefined;

function toGeneration(row: any): Generation {
  return {
    id: row.id,
    prompt_id: row.prompt_id,
    output: JSON.parse(row.output_json) as GenerationOutput,
    text: row.text,
    word_count: row.word_count,
    verbatim_pct: row.verbatim_pct,
    instruction: row.instruction,
    created_at: row.created_at,
  };
}

function appDetail(id: number) {
  const application = getApp(id);
  if (!application) return null;
  const prompts = db.prepare('SELECT * FROM prompts WHERE application_id = ? ORDER BY id').all(id) as unknown as Prompt[];
  const out = prompts.map((p) => ({
    ...p,
    generations: (
      db.prepare('SELECT * FROM generations WHERE prompt_id = ? ORDER BY id DESC').all(p.id) as any[]
    ).map(toGeneration),
  }));
  return { ...application, prompts: out };
}

app.get('/api/applications', (_req, res) => {
  const rows = db
    .prepare(
      `SELECT a.*, (SELECT COUNT(*) FROM prompts p WHERE p.application_id = a.id) AS prompt_count
       FROM applications a ORDER BY a.id DESC`,
    )
    .all();
  res.json(rows);
});

app.post('/api/applications', (req, res) => {
  const b = req.body ?? {};
  const prompts = (Array.isArray(b.prompts) ? b.prompts : []).filter((p: any) => str(p.prompt_text).trim());
  if (!str(b.name).trim() || prompts.length === 0) {
    return void res.status(400).json({ error: 'A name and at least one prompt are required.' });
  }
  const r = db
    .prepare('INSERT INTO applications (name,org,deadline,vibe_notes,project,kind) VALUES (?,?,?,?,?,?)')
    .run(
      str(b.name).trim(),
      str(b.org).trim(),
      str(b.deadline).trim(),
      str(b.vibe_notes).trim(),
      str(b.project).trim(),
      b.kind === 'cv' ? 'cv' : 'writing',
    );
  const id = Number(r.lastInsertRowid);
  const ins = db.prepare('INSERT INTO prompts (application_id,prompt_text,word_limit,limit_kind) VALUES (?,?,?,?)');
  for (const p of prompts) ins.run(id, str(p.prompt_text).trim(), numOrNull(p.word_limit), p.limit_kind === 'target' ? 'target' : 'max');
  res.json(appDetail(id));
});

app.get('/api/applications/:id', (req, res) => {
  const d = appDetail(Number(req.params.id));
  d ? res.json(d) : res.status(404).json({ error: 'Not found' });
});

app.delete('/api/applications/:id', (req, res) => {
  db.prepare('DELETE FROM applications WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// ---------- generation ----------
/** The documents a generation may draw on, or an error message if there are none. */
function libraryFor(application: Application): { library: Doc[] } | { error: string } {
  const all = docs(application.kind);
  if (all.length === 0) {
    return {
      error: application.kind === 'cv' ? 'You have no CV versions yet. Add some on the CVs tab first.' : 'Your library is empty. Add some past writing first.',
    };
  }
  // The whole library is available; the project only sets the order and the prompt's preference.
  const library = orderForProject(all, application.project, application.earlier_projects);
  return { library };
}

const latestGeneration = (promptId: number) =>
  db.prepare('SELECT * FROM generations WHERE prompt_id = ? ORDER BY id DESC LIMIT 1').get(promptId) as any;

function insertGeneration(promptId: number, output: GenerationOutput, library: Doc[], instruction = ''): Generation {
  const verified = verifySegments(output, library);
  const text = joinSegments(verified.segments);
  const r = db
    .prepare('INSERT INTO generations (prompt_id,output_json,text,word_count,verbatim_pct,instruction) VALUES (?,?,?,?,?,?)')
    .run(promptId, JSON.stringify(verified), text, countWords(text), verbatimPct(verified.segments), instruction);
  return toGeneration(db.prepare('SELECT * FROM generations WHERE id = ?').get(Number(r.lastInsertRowid)));
}

const promptsOf = (applicationId: number) =>
  db.prepare('SELECT * FROM prompts WHERE application_id = ? ORDER BY id').all(applicationId) as unknown as Prompt[];

app.post('/api/prompts/:id/generate', async (req, res) => {
  const prompt = getPrompt(Number(req.params.id));
  if (!prompt) return void res.status(404).json({ error: 'Prompt not found' });
  const application = getApp(prompt.application_id)!;
  const lib = libraryFor(application);
  if ('error' in lib) return void res.status(400).json({ error: lib.error });

  const instruction = str(req.body?.instruction).trim();
  const previousRow = instruction ? latestGeneration(prompt.id) : undefined;
  // Answers already written for the application's other prompts, so this one doesn't repeat them.
  const others = promptsOf(application.id)
    .filter((p) => p.id !== prompt.id)
    .flatMap((p) => {
      const g = latestGeneration(p.id);
      return g ? [{ prompt_text: p.prompt_text, text: g.text as string }] : [];
    });

  try {
    const raw = await askClaude(
      buildUserPrompt({
        docs: lib.library,
        app: application,
        prompt,
        instruction,
        previous: previousRow ? toGeneration(previousRow) : undefined,
        others,
      }),
      application.kind,
    );
    res.json(insertGeneration(prompt.id, raw, lib.library, instruction));
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

/** Answers all of an application's prompts in one Claude call, so the answers share out the library instead of repeating it. */
app.post('/api/applications/:id/generate-all', async (req, res) => {
  const application = getApp(Number(req.params.id));
  if (!application) return void res.status(404).json({ error: 'Not found' });
  if (application.kind === 'cv') return void res.status(400).json({ error: 'A CV has a single job description.' });
  const lib = libraryFor(application);
  if ('error' in lib) return void res.status(400).json({ error: lib.error });

  // Optionally limit to some prompts (e.g. only those without an answer yet).
  const only: number[] | null = Array.isArray(req.body?.prompt_ids) ? req.body.prompt_ids.map(Number) : null;
  const prompts = promptsOf(application.id).filter((p) => !only || only.includes(p.id));
  if (prompts.length === 0) return void res.status(400).json({ error: 'No prompts to answer.' });

  try {
    const answers = await askJoint(
      buildJointPrompt({ docs: lib.library, app: application, prompts }),
      prompts.map((p) => p.id),
    );
    db.exec('BEGIN');
    try {
      for (const p of prompts) insertGeneration(p.id, answers.get(p.id)!, lib.library);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    res.json(appDetail(application.id));
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

/** Interview questions for whatever the latest drafts say is missing. */
app.post('/api/applications/:id/interview', async (req, res) => {
  const application = getApp(Number(req.params.id));
  if (!application) return void res.status(404).json({ error: 'Not found' });
  if (application.kind === 'cv') return void res.status(400).json({ error: 'Interviews are for writing applications.' });
  const lib = libraryFor(application);
  if ('error' in lib) return void res.status(400).json({ error: lib.error });
  const drafts = promptsOf(application.id).map((prompt) => {
    const g = latestGeneration(prompt.id);
    return g ? { prompt, output: JSON.parse(g.output_json) as GenerationOutput, text: g.text as string } : { prompt };
  });
  try {
    res.json(await makeInterview({ docs: lib.library, app: application, drafts }));
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

/** Saves interview answers into the library (type "interview") so they are used now and in later applications. */
app.post('/api/applications/:id/interview/answers', (req, res) => {
  const application = getApp(Number(req.params.id));
  if (!application) return void res.status(404).json({ error: 'Not found' });
  const items = (Array.isArray(req.body?.answers) ? req.body.answers : []).filter((a: any) => str(a.answer).trim());
  if (items.length === 0) return void res.status(400).json({ error: 'Answer at least one question first.' });
  try {
    db.exec('BEGIN');
    try {
      for (const a of items) {
        const q = str(a.question).trim();
        writeDoc(null, {
          kind: 'writing',
          title: `Interview, ${application.name}: ${q.replace(/\s+/g, ' ').slice(0, 70)}`,
          application: application.name,
          project: application.project,
          type: 'interview',
          audience: application.org,
          written_at: new Date().toISOString().slice(0, 10),
          source_prompt: q,
          body: a.answer,
        });
      }
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    res.json({ saved: items.length });
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});

/** Split a pasted block of questions into separate prompts (with word limits) for review. */
app.post('/api/prompts/split', async (req, res) => {
  const text = str(req.body?.text).trim();
  if (countWords(text) < 3) return void res.status(400).json({ error: 'Paste the questions first.' });
  try {
    res.json({ prompts: await splitPrompts(text) });
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

/** Save a generation's text (optionally edited) back into the library. */
app.post('/api/generations/:id/save', (req, res) => {
  const row = db.prepare('SELECT * FROM generations WHERE id = ?').get(Number(req.params.id)) as any;
  if (!row) return void res.status(404).json({ error: 'Not found' });
  const prompt = getPrompt(row.prompt_id)!;
  const application = getApp(prompt.application_id)!;
  try {
    const doc = writeDoc(null, {
      kind: application.kind,
      title: req.body?.title || application.name,
      project: req.body?.project ?? application.project,
      type: req.body?.type ?? '',
      audience: req.body?.audience ?? application.org,
      written_at: new Date().toISOString().slice(0, 10),
      outcome: req.body?.outcome ?? '',
      source_prompt: prompt.prompt_text,
      source_word_limit: prompt.word_limit,
      body: req.body?.body || row.text,
    });
    res.json(doc);
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});

app.get('/api/export', (_req, res) => {
  const applications = (db.prepare('SELECT id FROM applications').all() as any[]).map((a) => appDetail(a.id));
  res.setHeader('Content-Disposition', 'attachment; filename="appception-export.json"');
  res.json({ exported_at: new Date().toISOString(), documents: [...docs('writing'), ...docs('cv')], project_links: projectLinks(), applications });
});

// ---------- static (production) ----------
const dist = fileURLToPath(new URL('../dist', import.meta.url));
if (process.env.NODE_ENV === 'production' && existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(`${dist}/index.html`));
}

const port = Number(process.env.PORT ?? 4477);
app.listen(port, '127.0.0.1', () => console.log(`Appception API on http://127.0.0.1:${port}`));
