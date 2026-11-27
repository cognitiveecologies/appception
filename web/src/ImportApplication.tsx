import { useEffect, useState } from 'react';
import { api, countWords } from './api.ts';

interface Item {
  question: string;
  word_limit: number | null;
  answer: string;
  type: string;
  answer_verified: boolean;
  question_verified: boolean;
  keep: boolean;
}
interface Extracted { application_name: string; organization: string; items: Omit<Item, 'keep'>[] }

const OUTCOMES = ['', 'accepted', 'waitlisted', 'rejected', 'unknown'];

export function ImportApplication({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [org, setOrg] = useState('');
  const [date, setDate] = useState('');
  const [outcome, setOutcome] = useState('');
  const [project, setProject] = useState('');
  const [projects, setProjects] = useState<string[]>([]);
  const [items, setItems] = useState<Item[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api<{ name: string }[]>('/projects').then((rows) => setProjects(rows.map((r) => r.name)));
  }, []);

  async function extract() {
    setBusy(true);
    setError('');
    try {
      const r = await api<Extracted>('/import/extract', { body: { text } });
      if (r.items.length === 0) throw new Error("Couldn't find any question-and-answer pairs. Make sure the paste includes the questions and your answers.");
      setName((n) => n || r.application_name);
      setOrg((o) => o || r.organization);
      setItems(r.items.map((i) => ({ ...i, keep: true })));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const upd = (i: number, patch: Partial<Item>) => setItems((cur) => cur && cur.map((it, j) => (j === i ? { ...it, ...patch } : it)));
  const kept = items?.filter((i) => i.keep && i.answer.trim()) ?? [];

  async function save() {
    setBusy(true);
    setError('');
    try {
      await api('/import/save', { body: { application: name, organization: org, project, written_at: date, outcome, items: kept } });
      onDone();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="card form">
      <h2>Import a full application</h2>

      {!items && (
        <>
          <p className="muted">Paste a whole past application: the questions, their word limits, and the answers you gave. Claude splits it into separate items. You review them before anything is saved, and your answers are never reworded.</p>
          <label>Application text
            <textarea className="big" value={text} onChange={(e) => setText(e.target.value)} placeholder={'Paste the full application here, e.g.\n\nQ1. Describe your practice (max 150 words)\nI make quiet sculptures…\n\nQ2. Why this residency? (100 words)\n…'} autoFocus />
            <span className="hint">{countWords(text)} words</span>
          </label>
          {busy && <div className="busy"><span className="spinner" /> Reading your application… this usually takes 15–90 seconds.</div>}
          {error && <p className="error">{error}</p>}
          <div className="row">
            <button className="primary" disabled={busy || countWords(text) < 5} onClick={extract}>Extract questions and answers</button>
            <button className="ghost" onClick={onCancel}>Cancel</button>
          </div>
        </>
      )}

      {items && (
        <>
          <p className="muted">Found {items.length} item{items.length === 1 ? '' : 's'}. Check them, fix anything, and untick what you don't want to keep. Each one is saved as its own library entry with its question and word limit attached.</p>
          <div className="grid">
            <label>Application name<input value={name} onChange={(e) => setName(e.target.value)} /></label>
            <label>Organization<input value={org} onChange={(e) => setOrg(e.target.value)} /></label>
            <label>Project
              <input list="import-projects" value={project} onChange={(e) => setProject(e.target.value)} placeholder="which project you applied with" />
              <datalist id="import-projects">{projects.map((t) => <option key={t} value={t} />)}</datalist>
            </label>
            <label>Date<input value={date} onChange={(e) => setDate(e.target.value)} placeholder="2024-03 or 2024" /></label>
            <label>Outcome
              <select value={outcome} onChange={(e) => setOutcome(e.target.value)}>
                {OUTCOMES.map((o) => <option key={o} value={o}>{o || '—'}</option>)}
              </select>
            </label>
          </div>

          {items.map((it, i) => {
            const words = countWords(it.answer);
            const over = it.word_limit != null && words > it.word_limit;
            return (
              <div key={i} className={`card item form inner${it.keep ? '' : ' off'}`}>
                <div className="row between">
                  <label className="checkrow"><input type="checkbox" checked={it.keep} onChange={(e) => upd(i, { keep: e.target.checked })} /> Item {i + 1}</label>
                  <span className="row">
                    <span className={`flag ${it.answer_verified ? 'ok' : 'bad'}`}>{it.answer_verified ? 'answer matches your paste' : 'answer differs from your paste, check it'}</span>
                    {!it.question_verified && <span className="flag bad">question differs from paste</span>}
                  </span>
                </div>
                <label>Question<textarea value={it.question} onChange={(e) => upd(i, { question: e.target.value })} /></label>
                <div className="row">
                  <label className="inline">Word limit<input type="number" min="1" value={it.word_limit ?? ''} onChange={(e) => upd(i, { word_limit: e.target.value ? Number(e.target.value) : null })} /></label>
                  <label className="inline">Type<input value={it.type} onChange={(e) => upd(i, { type: e.target.value })} /></label>
                  <span className={over ? 'stat bad' : 'stat'}>{words}{it.word_limit ? ` / ${it.word_limit}` : ''} words</span>
                </div>
                <label>Your answer<textarea className="answer-edit" value={it.answer} onChange={(e) => upd(i, { answer: e.target.value })} /></label>
              </div>
            );
          })}

          {error && <p className="error">{error}</p>}
          <div className="row">
            <button className="primary" disabled={busy || kept.length === 0} onClick={save}>Save {kept.length} to library</button>
            <button className="ghost" disabled={busy} onClick={() => setItems(null)}>Back</button>
            <button className="ghost" disabled={busy} onClick={onCancel}>Cancel</button>
          </div>
        </>
      )}
    </div>
  );
}
