import { useEffect, useState } from 'react';
import { api } from './api.ts';

interface P { prompt_text: string; word_limit: string; limit_kind: 'max' | 'target' }
const blank = (): P => ({ prompt_text: '', word_limit: '', limit_kind: 'max' });

interface ProjectRow { name: string; doc_count: number; earlier: string[] }

export function NewApplication() {
  const [name, setName] = useState('');
  const [org, setOrg] = useState('');
  const [deadline, setDeadline] = useState('');
  const [vibe, setVibe] = useState('');
  const [project, setProject] = useState('');
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [prompts, setPrompts] = useState<P[]>([blank()]);
  const [pasteAll, setPasteAll] = useState(false);
  const [pasted, setPasted] = useState('');
  const [splitNote, setSplitNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { api<ProjectRow[]>('/projects').then(setProjects); }, []);
  const earlier = projects.find((p) => p.name === project)?.earlier ?? [];

  const upd = (i: number, patch: Partial<P>) => setPrompts((ps) => ps.map((p, j) => (j === i ? { ...p, ...patch } : p)));

  async function split() {
    setBusy(true);
    setError('');
    try {
      const r = await api<{ prompts: (P & { word_limit: number | null; verified: boolean })[] }>('/prompts/split', { body: { text: pasted } });
      if (r.prompts.length === 0) throw new Error("Couldn't find any questions in that paste.");
      setPrompts(r.prompts.map((p) => ({ prompt_text: p.prompt_text, word_limit: p.word_limit ? String(p.word_limit) : '', limit_kind: p.limit_kind })));
      const unverified = r.prompts.filter((p) => !p.verified).length;
      setSplitNote(
        `Found ${r.prompts.length} question${r.prompts.length === 1 ? '' : 's'}. Check the wording and word limits below.` +
          (unverified ? ` ${unverified} didn't match your paste exactly, so compare ${unverified === 1 ? 'it' : 'them'} with the original.` : ''),
      );
      setPasteAll(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function create() {
    setBusy(true);
    setError('');
    try {
      const created = await api<{ id: number }>('/applications', { body: { name, org, deadline, vibe_notes: vibe, project, prompts } });
      location.hash = `#/app/${created.id}?go=1`;
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <section>
      <h1>New application</h1>
      <p className="muted">Paste what they're asking for. Appception will assemble answers from your library.</p>
      <div className="card form">
        <div className="grid">
          <label>Application name<input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Tidewater Residency 2027" autoFocus /></label>
          <label>Organization<input value={org} onChange={(e) => setOrg(e.target.value)} /></label>
          <label>Deadline<input value={deadline} onChange={(e) => setDeadline(e.target.value)} placeholder="optional" /></label>
          <label>Project
            <select value={project} onChange={(e) => setProject(e.target.value)}>
              <option value="">— any project —</option>
              {projects.map((p) => (
                <option key={p.name} value={p.name}>{p.name}{p.doc_count ? ` (${p.doc_count})` : ''}</option>
              ))}
            </select>
            <span className="fieldNote">
              {project
                ? `"${project}" writing is preferred${earlier.length ? `, along with its earlier versions (${earlier.join(', ')}), which will be renamed to "${project}"` : ''}. The rest of your library is used for general material.`
                : projects.length
                  ? 'Which project are you applying with?'
                  : 'Tag library pieces with a project to choose one here.'}
            </span>
          </label>
        </div>
        <label>Context / desired vibe
          <textarea value={vibe} onChange={(e) => setVibe(e.target.value)} placeholder="Who is this for, and what should it feel like? e.g. small rural residency, warm and grounded, lean on teaching." />
        </label>
      </div>

      {pasteAll ? (
        <div className="card form">
          <div className="row between"><h2>All the questions</h2>
            <button className="ghost small" onClick={() => setPasteAll(false)}>Enter them one at a time</button>
          </div>
          <label>Paste every question from the application, with word limits
            <textarea className="big" value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder="Paste the whole set of questions together. Appception splits them up, then writes all the answers in one pass so they share out your library instead of repeating each other." />
          </label>
          <div className="row">
            <button className="primary" disabled={busy || !pasted.trim()} onClick={split}>{busy ? 'Splitting…' : 'Split into questions'}</button>
          </div>
        </div>
      ) : (
        <>
          {splitNote && <p className="muted">{splitNote}</p>}
          {prompts.map((p, i) => (
            <div className="card form" key={i}>
              <div className="row between"><h2>Prompt {i + 1}</h2>
                {prompts.length > 1 && <button className="ghost small danger" onClick={() => setPrompts((ps) => ps.filter((_, j) => j !== i))}>Remove</button>}
              </div>
              <label>Question / prompt
                <textarea className="big" value={p.prompt_text} onChange={(e) => upd(i, { prompt_text: e.target.value })} placeholder="Paste the prompt exactly as the application words it." />
              </label>
              <div className="row">
                <label className="inline">Word limit
                  <input type="number" min="1" value={p.word_limit} onChange={(e) => upd(i, { word_limit: e.target.value })} placeholder="e.g. 250" />
                </label>
                <label className="inline">Treat as
                  <select value={p.limit_kind} onChange={(e) => upd(i, { limit_kind: e.target.value as 'max' | 'target' })}>
                    <option value="max">maximum</option>
                    <option value="target">target</option>
                  </select>
                </label>
              </div>
            </div>
          ))}
          <div className="row">
            <button className="ghost" onClick={() => setPrompts((ps) => [...ps, blank()])}>+ Add another prompt</button>
            <button className="ghost" onClick={() => setPasteAll(true)}>Paste all the questions at once</button>
          </div>
          {prompts.filter((p) => p.prompt_text.trim()).length > 1 && (
            <p className="muted">These answers will be written together in one pass, so they divide your library between them rather than repeating each other.</p>
          )}
        </>
      )}
      {error && <p className="error">{error}</p>}
      {!pasteAll && <div className="row">
        <button className="primary" disabled={busy || !name.trim() || !prompts.some((p) => p.prompt_text.trim())} onClick={create}>
          Create and generate
        </button>
      </div>}
    </section>
  );
}
