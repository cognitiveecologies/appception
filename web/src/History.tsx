import { useEffect, useState } from 'react';
import type { Application } from '../../shared/types.ts';
import { api } from './api.ts';

type Row = Application & { prompt_count: number };

export function History() {
  const [rows, setRows] = useState<Row[]>([]);
  const load = () => api<Row[]>('/applications').then(setRows);
  useEffect(() => { load(); }, []);
  return (
    <section>
      <h1>History</h1>
      {rows.length === 0 && <div className="empty"><p>No applications yet.</p></div>}
      <ul className="docs">
        {rows.map((a) => (
          <li key={a.id} className="card doc">
            <div className="row between">
              <a href={`#/app/${a.id}`}><strong>{a.name}</strong></a>
              <span className="muted">{a.created_at.slice(0, 10)}</span>
            </div>
            <div className="tags">
              {a.kind === 'cv' && <span className="tag">CV</span>}
              {a.org && <span className="tag">{a.org}</span>}
              {a.project && <span className="tag project">{a.project}</span>}
              {a.kind !== 'cv' && <span className="tag">{a.prompt_count} prompt{a.prompt_count === 1 ? '' : 's'}</span>}
              {a.deadline && <span className="tag">due {a.deadline}</span>}
            </div>
            <div className="row">
              <a className="btn ghost small" href={`#/app/${a.id}`}>Open</a>
              <button className="ghost small danger" onClick={async () => { if (confirm(`Delete "${a.name}"?`)) { await api(`/applications/${a.id}`, { method: 'DELETE' }); load(); } }}>Delete</button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
