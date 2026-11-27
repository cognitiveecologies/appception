import { useEffect, useMemo, useState } from 'react';
import type { Application, Doc, Generation, Prompt } from '../../shared/types.ts';
import { api, countWords } from './api.ts';
import type { ProjectRow } from './ProjectVersions.tsx';

type AppDetail = Application & { prompts: (Prompt & { generations: Generation[] })[] };
interface Entries { project: string; documents: Doc[]; applications: AppDetail[] }

/** One prompt and its answer, whichever place it came from. */
interface Entry { key: string; source: 'library' | 'application'; origin: string; date: string; prompt: string; answer: string; limit: number | null }

function toEntries(data: Entries): Entry[] {
  const out: Entry[] = [];
  for (const a of data.applications) {
    for (const p of a.prompts) {
      const g = p.generations[0]; // newest
      if (!g?.text.trim()) continue;
      out.push({ key: `p${p.id}`, source: 'application', origin: a.name + (a.org ? ` (${a.org})` : ''), date: a.created_at.slice(0, 10), prompt: p.prompt_text, answer: g.text, limit: p.word_limit });
    }
  }
  for (const d of data.documents) {
    if (!d.source_prompt.trim() && !d.body.trim()) continue;
    out.push({ key: `d${d.id}`, source: 'library', origin: [d.application, d.title].filter(Boolean).join(' – ') || 'Library piece', date: d.written_at, prompt: d.source_prompt, answer: d.body, limit: d.source_word_limit });
  }
  return out;
}

export function toText(project: string, entries: Entry[]): string {
  const rule = '='.repeat(60);
  const blocks = entries.map((e, i) => {
    const head = [`${i + 1}. ${e.origin}`, e.date, e.source === 'application' ? 'generated answer' : 'past writing'].filter(Boolean).join(' · ');
    return [
      rule, head, rule, '',
      `PROMPT${e.limit ? ` (${e.limit} words)` : ''}:`,
      e.prompt.trim() || '(no prompt recorded)', '',
      'ANSWER:',
      e.answer.trim(),
    ].join('\n');
  });
  return [`${project}`, `${entries.length} prompt${entries.length === 1 ? '' : 's'} and answers`, '', ...blocks.flatMap((b) => [b, ''])].join('\n');
}

function download(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function ProjectPage() {
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [search, setSearch] = useState('');
  const [project, setProject] = useState('');
  const [earlier, setEarlier] = useState(false);
  const [data, setData] = useState<Entries | null>(null);
  const [q, setQ] = useState('');
  const [source, setSource] = useState<'all' | 'library' | 'application'>('all');
  const [off, setOff] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');

  useEffect(() => { api<ProjectRow[]>('/projects').then(setProjects).catch((e) => setError(e.message)); }, []);
  useEffect(() => {
    if (!project) return setData(null);
    setOff(new Set());
    api<Entries>(`/projects/entries?project=${encodeURIComponent(project)}${earlier ? '&earlier=1' : ''}`).then(setData).catch((e) => setError(e.message));
  }, [project, earlier]);

  const matches = projects.filter((p) => p.name.toLowerCase().includes(search.toLowerCase()));
  const entries = useMemo(() => (data ? toEntries(data) : []), [data]);
  const shown = entries.filter(
    (e) => (source === 'all' || e.source === source) && (!q || `${e.origin} ${e.prompt} ${e.answer}`.toLowerCase().includes(q.toLowerCase())),
  );
  const chosen = shown.filter((e) => !off.has(e.key));
  const toggle = (k: string) => setOff((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });
  const filename = `${project.replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'project'}-prompts-and-answers.txt`;

  return (
    <section>
      <h1>Projects</h1>
      <p className="muted">Pick a project to see every prompt and answer written for it, then export them as one plain-text file.</p>
      {error && <p className="error">{error}</p>}

      <div className="card">
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search projects…" />
        <div className="tags">
          {matches.length === 0 && <span className="muted">No matching projects.</span>}
          {matches.map((p) => (
            <button key={p.name} className={`tag project${p.name === project ? ' on' : ''}`} style={p.name === project ? { background: 'var(--accent)', color: '#fff' } : undefined} onClick={() => setProject(p.name)}>
              {p.name}
            </button>
          ))}
        </div>
      </div>

      {project && data && (
        <>
          <div className="row between" style={{ marginTop: 16 }}>
            <div>
              <h2 className="sectionTitle">{project}</h2>
              <p className="muted">{entries.length} prompt{entries.length === 1 ? '' : 's'} with answers · {chosen.length} selected for export</p>
            </div>
            <button className="primary" disabled={chosen.length === 0} onClick={() => download(filename, toText(project, chosen))}>
              Export as text (.txt)
            </button>
          </div>

          <div className="row filters">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter these prompts and answers…" />
            <select value={source} onChange={(e) => setSource(e.target.value as typeof source)}>
              <option value="all">All sources</option>
              <option value="application">Generated applications</option>
              <option value="library">Past writing</option>
            </select>
            <label className="row"><input type="checkbox" checked={earlier} onChange={(e) => setEarlier(e.target.checked)} /> Include earlier versions</label>
            <button className="ghost small" onClick={() => setOff(new Set())}>Select all</button>
            <button className="ghost small" onClick={() => setOff(new Set(shown.map((e) => e.key)))}>Select none</button>
          </div>

          {shown.length === 0 && <div className="empty"><p>Nothing for this project{q ? ' matches that filter' : ' yet'}.</p></div>}
          <ul className="docs">
            {shown.map((e) => (
              <li key={e.key} className="card doc" style={off.has(e.key) ? { opacity: 0.5 } : undefined}>
                <div className="row between">
                  <label className="row"><input type="checkbox" checked={!off.has(e.key)} onChange={() => toggle(e.key)} /> <strong>{e.origin}</strong></label>
                  <span className="muted">{e.date} · {countWords(e.answer)} words</span>
                </div>
                <div className="tags"><span className="tag">{e.source === 'application' ? 'generated answer' : 'past writing'}</span></div>
                <p className="muted" style={{ whiteSpace: 'pre-wrap' }}><strong>Prompt{e.limit ? ` (${e.limit} words)` : ''}:</strong> {e.prompt || '(none recorded)'}</p>
                <p style={{ whiteSpace: 'pre-wrap' }}>{e.answer}</p>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
