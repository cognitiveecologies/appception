import { useEffect, useMemo, useState } from 'react';
import type { Doc, Kind } from '../../shared/types.ts';
import { api, countWords } from './api.ts';
import { ImportApplication } from './ImportApplication.tsx';
import { ProjectVersions } from './ProjectVersions.tsx';

const TYPES = ['cover letter', 'resume', 'artist statement', 'short answer', 'bio', 'project description', 'other'];
const OUTCOMES = ['', 'accepted', 'waitlisted', 'rejected', 'unknown'];
const CV_TYPES = ['general', 'academic', 'teaching', 'arts admin', 'industry', 'creative', 'short version'];
/** Project filter value meaning "untagged only"; can't collide with a real project name. */
const NO_PROJECT = '\u0000';

interface Draft {
  title: string; application: string; project: string; type: string; audience: string; written_at: string; outcome: string;
  source_prompt: string; source_word_limit: string; body: string;
}
const empty: Draft = { title: '', application: '', project: '', type: '', audience: '', written_at: '', outcome: '', source_prompt: '', source_word_limit: '', body: '' };
const toDraft = (d: Doc): Draft => ({ ...d, source_word_limit: d.source_word_limit?.toString() ?? '' });

export function Library({ kind = 'writing' }: { kind?: Kind }) {
  const cv = kind === 'cv';
  const [docs, setDocs] = useState<Doc[]>([]);
  const [editing, setEditing] = useState<{ id: number | null; draft: Draft } | null>(null);
  const [bulk, setBulk] = useState(false);
  const [importing, setImporting] = useState(false);
  const [q, setQ] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [projectFilter, setProjectFilter] = useState('');
  const [error, setError] = useState('');

  const load = () => api<Doc[]>(`/documents?kind=${kind}`).then(setDocs);
  useEffect(() => { load(); }, []);

  const types = useMemo(() => [...new Set(docs.map((d) => d.type).filter(Boolean))].sort(), [docs]);
  const audiences = useMemo(() => [...new Set(docs.map((d) => d.audience).filter(Boolean))].sort(), [docs]);
  const projects = useMemo(() => [...new Set(docs.map((d) => d.project).filter(Boolean))].sort(), [docs]);
  const shown = docs.filter(
    (d) =>
      (!typeFilter || d.type === typeFilter) &&
      (!projectFilter || (projectFilter === NO_PROJECT ? !d.project : d.project === projectFilter)) &&
      (!q || `${d.title} ${d.body} ${d.audience} ${d.application} ${d.project} ${d.source_prompt}`.toLowerCase().includes(q.toLowerCase())),
  );
  const totalWords = docs.reduce((n, d) => n + countWords(d.body), 0);

  async function save() {
    if (!editing) return;
    setError('');
    const { id, draft } = editing;
    try {
      if (bulk && id == null) {
        const parts = draft.body.split(/^\s*---+\s*$/m).map((s) => s.trim()).filter(Boolean);
        for (const body of parts) await api('/documents', { body: { ...draft, title: '', body, kind } });
      } else {
        await api(id == null ? '/documents' : `/documents/${id}`, { method: id == null ? 'POST' : 'PUT', body: { ...draft, kind } });
      }
      setEditing(null);
      setBulk(false);
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const set = (k: keyof Draft) => (e: { target: { value: string } }) =>
    setEditing((cur) => cur && { ...cur, draft: { ...cur.draft, [k]: e.target.value } });

  return (
    <section>
      <div className="row between">
        <div>
          {cv ? <h2 className="sectionTitle">CV versions</h2> : <h1>Library</h1>}
          <p className="muted">{docs.length} {cv ? 'CV versions' : 'documents'} · {totalWords.toLocaleString()} words. {cv ? 'New CVs are assembled only from these.' : 'Everything here is available to every generation.'}</p>
        </div>
        {!editing && !importing && (
          <div className="row">
            {!cv && <button className="ghost" onClick={() => setImporting(true)}>Import application</button>}
            <button className="ghost" onClick={() => { setBulk(true); setEditing({ id: null, draft: empty }); }}>Bulk paste</button>
            <button className="primary" onClick={() => { setBulk(false); setEditing({ id: null, draft: empty }); }}>{cv ? 'Add CV version' : 'Add document'}</button>
          </div>
        )}
      </div>

      {importing && <ImportApplication onDone={() => { setImporting(false); load(); }} onCancel={() => setImporting(false)} />}

      {editing && (
        <div className="card form">
          <h2>{editing.id == null ? (bulk ? 'Bulk paste' : cv ? 'Add CV version' : 'Add document') : cv ? 'Edit CV version' : 'Edit document'}</h2>
          {bulk && <p className="muted">Paste several {cv ? 'CVs' : 'documents'} at once. Put a line containing only <code>---</code> between them. They all get the metadata below; you can refine each one afterward.</p>}
          <label>{bulk ? 'Documents' : 'Text'}
            <textarea className="big" value={editing.draft.body} onChange={set('body')} placeholder={cv ? 'Paste a full CV, exactly as you use it…' : 'Paste your cover letter, statement, or answer here…'} autoFocus />
            {!bulk && <span className="hint">{countWords(editing.draft.body)} words</span>}
          </label>
          <div className="grid">
            {!bulk && !cv && <label>Application<input value={editing.draft.application} onChange={set('application')} placeholder="which application it came from" /></label>}
            {!cv && (
              <label>Project
                <input list="projects" value={editing.draft.project} onChange={set('project')} placeholder="which project you applied with" />
                <datalist id="projects">{projects.map((t) => <option key={t} value={t} />)}</datalist>
              </label>
            )}
            {!bulk && <label>Title<input value={editing.draft.title} onChange={set('title')} placeholder={cv ? 'e.g. CV: teaching jobs 2025' : 'e.g. Tidewater Residency 2024'} /></label>}
            <label>{cv ? 'Role / purpose' : 'Type'}
              <input list="types" value={editing.draft.type} onChange={set('type')} placeholder={cv ? 'teaching, arts admin, academic…' : 'cover letter, statement…'} />
              <datalist id="types">{[...new Set([...(cv ? CV_TYPES : TYPES), ...types])].map((t) => <option key={t} value={t} />)}</datalist>
            </label>
            <label>{cv ? 'Employer / field' : 'Audience / vibe'}
              <input list="audiences" value={editing.draft.audience} onChange={set('audience')} placeholder="residency, grant, job, gallery…" />
              <datalist id="audiences">{audiences.map((t) => <option key={t} value={t} />)}</datalist>
            </label>
            <label>Date written<input value={editing.draft.written_at} onChange={set('written_at')} placeholder="2024-03 or 2024" /></label>
            <label>Outcome
              <select value={editing.draft.outcome} onChange={set('outcome')}>
                {OUTCOMES.map((o) => <option key={o} value={o}>{o || '—'}</option>)}
              </select>
            </label>
          </div>
          {!bulk && (
            <details>
              <summary>{cv ? 'Job description this was written for (optional, helps matching)' : 'Original prompt and word limit (optional)'}</summary>
              <div className="grid">
                <label className="span2">{cv ? 'Job description' : 'Prompt it answered'}<textarea value={editing.draft.source_prompt} onChange={set('source_prompt')} /></label>
                {!cv && <label>Word limit<input type="number" value={editing.draft.source_word_limit} onChange={set('source_word_limit')} /></label>}
              </div>
            </details>
          )}
          {error && <p className="error">{error}</p>}
          <div className="row">
            <button className="primary" onClick={save} disabled={!editing.draft.body.trim()}>Save</button>
            <button className="ghost" onClick={() => { setEditing(null); setBulk(false); setError(''); }}>Cancel</button>
          </div>
        </div>
      )}

      {!cv && <ProjectVersions />}

      {docs.length > 0 && (
        <div className="row filters">
          <input placeholder="Search text…" value={q} onChange={(e) => setQ(e.target.value)} />
          <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
            <option value="">{cv ? 'All purposes' : 'All types'}</option>
            {types.map((t) => <option key={t}>{t}</option>)}
          </select>
          {!cv && projects.length > 0 && (
            <select value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)}>
              <option value="">All projects</option>
              {projects.map((t) => <option key={t}>{t}</option>)}
              <option value={NO_PROJECT}>No project</option>
            </select>
          )}
        </div>
      )}

      {docs.length === 0 && !editing && (
        <div className="empty">
          <p>{cv ? 'No CV versions yet. Paste in every CV you have, one per job or purpose. The more versions, the better the matches.' : 'Your library is empty. Paste in past cover letters, statements and short answers. The more, the better the matches.'}</p>
        </div>
      )}

      <ul className="docs">
        {shown.map((d) => (
          <li key={d.id} className="card doc">
            <div className="row between">
              <strong>{d.title}</strong>
              <span className="muted">{countWords(d.body)} words</span>
            </div>
            <div className="tags">
              {d.application && <span className="tag">{d.application}</span>}
              {d.project && <span className="tag project">{d.project}</span>}
              {d.type && <span className="tag">{d.type}</span>}
              {d.audience && <span className="tag">{d.audience}</span>}
              {d.written_at && <span className="tag">{d.written_at}</span>}
              {d.outcome && <span className={`tag outcome-${d.outcome}`}>{d.outcome}</span>}
            </div>
            {d.source_prompt && !cv && <p className="q">Q: {d.source_prompt.slice(0, 200)}{d.source_prompt.length > 200 ? '…' : ''}{d.source_word_limit ? ` (${d.source_word_limit} words)` : ''}</p>}
            <p className="preview">{d.body.slice(0, 260)}{d.body.length > 260 ? '…' : ''}</p>
            <div className="row">
              <button className="ghost small" onClick={() => { setBulk(false); setEditing({ id: d.id, draft: toDraft(d) }); window.scrollTo(0, 0); }}>Edit</button>
              <button className="ghost small danger" onClick={async () => { if (confirm(`Delete "${d.title}"?`)) { await api(`/documents/${d.id}`, { method: 'DELETE' }); load(); } }}>Delete</button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
