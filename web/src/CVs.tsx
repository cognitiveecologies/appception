import { useEffect, useState } from 'react';
import type { Application } from '../../shared/types.ts';
import { api } from './api.ts';
import { Library } from './Library.tsx';

type Row = Application & { prompt_count: number };

export function CVs() {
  const [title, setTitle] = useState('');
  const [employer, setEmployer] = useState('');
  const [jd, setJd] = useState('');
  const [emphasis, setEmphasis] = useState('');
  const [words, setWords] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [recent, setRecent] = useState<Row[]>([]);

  useEffect(() => {
    api<Row[]>('/applications').then((rows) => setRecent(rows.filter((r) => r.kind === 'cv').slice(0, 5)));
  }, []);

  async function create() {
    setBusy(true);
    setError('');
    try {
      const created = await api<{ id: number }>('/applications', {
        body: {
          kind: 'cv',
          name: title.trim() || 'Untitled role',
          org: employer,
          vibe_notes: emphasis,
          prompts: [{ prompt_text: jd, word_limit: words, limit_kind: 'target' }],
        },
      });
      location.hash = `#/app/${created.id}?go=1`;
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <section>
      <h1>CVs</h1>
      <p className="muted">Keep every version of your CV here. Paste a job description and Appception assembles a tailored CV from your existing versions, using only your own lines.</p>

      <div className="card form">
        <h2>New CV from a job description</h2>
        <label>Job description
          <textarea className="big" value={jd} onChange={(e) => setJd(e.target.value)} placeholder="Paste the full job posting here…" />
          <span className="hint">{(jd.trim().match(/\S+/g) ?? []).length} words</span>
        </label>
        <div className="grid">
          <label>Job title<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Gallery Education Coordinator" /></label>
          <label>Employer<input value={employer} onChange={(e) => setEmployer(e.target.value)} /></label>
          <label>Target length in words<input type="number" min="1" value={words} onChange={(e) => setWords(e.target.value)} placeholder="optional, e.g. 600" /></label>
        </div>
        <label>What to emphasise
          <textarea value={emphasis} onChange={(e) => setEmphasis(e.target.value)} placeholder="Optional. e.g. lead with teaching, keep it to one page, leave off the retail job." />
        </label>
        {error && <p className="error">{error}</p>}
        <div className="row">
          <button className="primary" disabled={busy || !jd.trim()} onClick={create}>Generate CV</button>
        </div>
      </div>

      {recent.length > 0 && (
        <>
          <h2 className="sectionTitle">Recent CVs</h2>
          <ul className="docs">
            {recent.map((a) => (
              <li key={a.id} className="card doc">
                <div className="row between">
                  <a href={`#/app/${a.id}`}><strong>{a.name}</strong></a>
                  <span className="muted">{a.created_at.slice(0, 10)}</span>
                </div>
                {a.org && <div className="tags"><span className="tag">{a.org}</span></div>}
              </li>
            ))}
          </ul>
        </>
      )}

      <hr className="divider" />
      <Library kind="cv" />
    </section>
  );
}
