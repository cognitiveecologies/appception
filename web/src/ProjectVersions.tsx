import { useEffect, useState } from 'react';
import { api } from './api.ts';

export interface ProjectRow { name: string; doc_count: number; predecessor: string; earlier: string[] }

/** Lets the writer say which project is a newer version of which, so earlier writing is reused under the current name. */
export function ProjectVersions({ onChange }: { onChange?: () => void }) {
  const [rows, setRows] = useState<ProjectRow[]>([]);
  const [open, setOpen] = useState(false);
  const [newer, setNewer] = useState('');
  const [older, setOlder] = useState('');
  const [error, setError] = useState('');

  const load = () => api<ProjectRow[]>('/projects').then(setRows);
  useEffect(() => { load(); }, []);

  async function link(project: string, predecessor: string) {
    setError('');
    try {
      await api('/projects/link', { method: 'PUT', body: { project, predecessor } });
      await load();
      onChange?.();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  }

  const linked = rows.filter((r) => r.predecessor);
  const names = rows.map((r) => r.name);

  return (
    <div className="card">
      <div className="row between">
        <strong>Project versions</strong>
        <button className="ghost small" onClick={() => setOpen(!open)}>{open ? 'Hide' : linked.length ? `Edit (${linked.length} linked)` : 'Link projects'}</button>
      </div>
      <p className="muted">
        When one project grew out of another (say, Salt Marsh became Tide Tables), link them. Applications for the newer project will reuse the older project's writing and call the work by its current name.
      </p>
      {linked.length > 0 && (
        <ul className="plain">
          {linked.map((r) => (
            <li key={r.name}>
              {[...r.earlier].reverse().join(' → ')} → <strong>{r.name}</strong>
            </li>
          ))}
        </ul>
      )}
      {open && (
        <>
          <div className="grid">
            <label>Newer project
              <input list="pv-names" value={newer} onChange={(e) => setNewer(e.target.value)} placeholder="e.g. Tide Tables" />
            </label>
            <label>is a newer version of
              <input list="pv-names" value={older} onChange={(e) => setOlder(e.target.value)} placeholder="e.g. Salt Marsh" />
            </label>
            <datalist id="pv-names">{names.map((n) => <option key={n} value={n} />)}</datalist>
          </div>
          <p className="fieldNote">Type a new name to add a project that has no writing tagged yet.</p>
          {error && <p className="error">{error}</p>}
          <div className="row">
            <button
              className="primary"
              disabled={!newer.trim() || !older.trim()}
              onClick={async () => { if (await link(newer.trim(), older.trim())) { setNewer(''); setOlder(''); } }}
            >Link</button>
          </div>
          {linked.length > 0 && (
            <ul className="plain">
              {linked.map((r) => (
                <li key={r.name} className="row between">
                  <span><strong>{r.name}</strong> is a newer version of {r.predecessor}</span>
                  <button className="ghost small danger" onClick={() => link(r.name, '')}>Unlink</button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
