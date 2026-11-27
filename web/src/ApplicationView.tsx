import { useEffect, useRef, useState } from 'react';
import type { Application, Doc, Generation, Prompt } from '../../shared/types.ts';
import { api } from './api.ts';
import { Interview } from './Interview.tsx';
import { NEW_TEXT_MAX_WORDS, newTextStats } from '../../shared/newtext.ts';

type Detail = Application & { prompts: (Prompt & { generations: Generation[] })[] };

export function ApplicationView({ id }: { id: number }) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [busy, setBusy] = useState<Record<number, boolean>>({});
  const [errors, setErrors] = useState<Record<number, string>>({});
  const autoRan = useRef(false);
  const [interviewing, setInterviewing] = useState(false);

  const reload = () => api<Detail>(`/applications/${id}`).then(setDetail);

  async function generate(promptId: number, instruction = '') {
    setBusy((b) => ({ ...b, [promptId]: true }));
    setErrors((e) => ({ ...e, [promptId]: '' }));
    try {
      await api(`/prompts/${promptId}/generate`, { body: { instruction } });
      await reload();
    } catch (e) {
      setErrors((er) => ({ ...er, [promptId]: (e as Error).message }));
    } finally {
      setBusy((b) => ({ ...b, [promptId]: false }));
    }
  }

  /** Answer several prompts in one Claude call so they divide the library between them. */
  async function generateTogether(promptIds: number[]) {
    setBusy((b) => ({ ...b, ...Object.fromEntries(promptIds.map((i) => [i, true])) }));
    setErrors((e) => ({ ...e, ...Object.fromEntries(promptIds.map((i) => [i, ''])) }));
    try {
      await api(`/applications/${id}/generate-all`, { body: { prompt_ids: promptIds } });
      await reload();
    } catch (e) {
      setErrors((er) => ({ ...er, ...Object.fromEntries(promptIds.map((i) => [i, (e as Error).message])) }));
    } finally {
      setBusy((b) => ({ ...b, ...Object.fromEntries(promptIds.map((i) => [i, false])) }));
    }
  }

  useEffect(() => {
    (async () => {
      const [d, library] = await Promise.all([api<Detail>(`/applications/${id}`), api<Doc[]>('/documents')]);
      setDetail(d);
      setDocs(library);
      if (location.hash.includes('go=1') && !autoRan.current) {
        autoRan.current = true;
        history.replaceState(null, '', `#/app/${id}`);
        const pending = d.prompts.filter((p) => p.generations.length === 0).map((p) => p.id);
        if (pending.length > 1 && d.kind === 'writing') generateTogether(pending);
        else pending.forEach((pid) => generate(pid));
      }
    })();
  }, [id]);

  if (!detail) return <p className="muted">Loading…</p>;

  const allIds = detail.prompts.map((p) => p.id);
  const missing = detail.prompts.filter((p) => p.generations[0]?.output.missing_content);
  const hasSavedInterview = (() => { try { return !!localStorage.getItem(`appception.interview.${id}`); } catch { return false; } })();
  const anyBusy = allIds.some((pid) => busy[pid]);
  const hasAnswers = detail.prompts.some((p) => p.generations.length > 0);

  return (
    <section>
      <a href={detail.kind === 'cv' ? '#/cvs' : '#/history'} className="muted">← {detail.kind === 'cv' ? 'CVs' : 'History'}</a>
      <h1>{detail.name}</h1>
      <div className="tags">
        {detail.org && <span className="tag">{detail.org}</span>}
        {detail.project && <span className="tag project">{detail.project}</span>}
        {detail.deadline && <span className="tag">due {detail.deadline}</span>}
      </div>
      {detail.project && <p className="muted">Prefers "{detail.project}" writing{detail.earlier_projects?.length ? ` and its earlier versions (${detail.earlier_projects.join(', ')}), which it names "${detail.project}"` : ''}, and draws general material from the rest of your library.</p>}
      {detail.vibe_notes && <p className="muted">{detail.vibe_notes}</p>}
      {detail.kind === 'writing' && !interviewing && missing.length > 0 && !anyBusy && (
        <div className="banner warn">
          <strong>This application is missing some content.</strong>
          <ul>
            {missing.map((p) => (
              <li key={p.id}>
                <em>{p.prompt_text.length > 90 ? p.prompt_text.slice(0, 90) + '…' : p.prompt_text}</em>
                {p.generations[0].output.gaps.length > 0 && <>: {p.generations[0].output.gaps.join(' ')}</>}
              </li>
            ))}
          </ul>
          <p>Your library doesn't have what these need, and Appception won't make it up. I can ask you a few questions instead. Answer by voice or typing, and they'll be worked into the answers.</p>
          <button className="primary" onClick={() => setInterviewing(true)}>{hasSavedInterview ? 'Continue the interview' : 'Start the interview'}</button>
        </div>
      )}
      {interviewing && (
        <Interview
          applicationId={id}
          onClose={() => setInterviewing(false)}
          onSubmit={async (answers) => {
            await api(`/applications/${id}/interview/answers`, { body: { answers } });
            setInterviewing(false);
            // Refresh the library so the new interview notes are known, then rewrite with them.
            api<Doc[]>('/documents').then(setDocs);
            await generateTogether(allIds);
          }}
        />
      )}
      {detail.kind === 'writing' && detail.prompts.length > 1 && (
        <div className="row">
          <button className="primary" disabled={anyBusy} onClick={() => generateTogether(allIds)}>
            {hasAnswers ? 'Regenerate all together' : 'Generate all together'}
          </button>
          <span className="muted">Writes every answer in one pass so they share out your library instead of repeating each other. Earlier versions are kept.</span>
        </div>
      )}

      {detail.prompts.map((p, i) => (
        <PromptCard
          key={p.id}
          index={i}
          prompt={p}
          docs={docs}
          busy={!!busy[p.id]}
          error={errors[p.id]}
          onGenerate={(instr) => generate(p.id, instr)}
          cv={detail.kind === 'cv'}
        />
      ))}
    </section>
  );
}

const hueFor = (docId: number | null) => (docId == null ? 0 : Math.round(docId * 137.5) % 360);

function PromptCard(props: {
  index: number;
  prompt: Prompt & { generations: Generation[] };
  docs: Doc[];
  busy: boolean;
  error?: string;
  onGenerate: (instruction: string) => void;
  cv: boolean;
}) {
  const { prompt, docs, busy, error, onGenerate, index, cv } = props;
  const [versionIdx, setVersionIdx] = useState(0);
  const [instr, setInstr] = useState('');
  const [selected, setSelected] = useState<number | null>(null);
  const [saving, setSaving] = useState<null | { title: string; type: string; outcome: string; body: string }>(null);
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);

  const gens = prompt.generations;
  const gen = gens[Math.min(versionIdx, gens.length - 1)];
  const docById = new Map(docs.map((d) => [d.id, d]));
  const over = gen && prompt.word_limit && prompt.limit_kind === 'max' && gen.word_count > prompt.word_limit;

  useEffect(() => { setVersionIdx(0); setSelected(null); setSaved(false); }, [gens.length]);

  const newStats = gen ? newTextStats(gen.output.segments) : { words: 0, share: 0, over: false };
  const sel = gen && selected != null ? gen.output.segments[selected] : null;
  const selDoc = sel?.source_doc_id != null ? docById.get(sel.source_doc_id) : undefined;

  return (
    <div className="card">
      <div className="row between">
        <h2>{cv ? 'Job description' : `Prompt ${index + 1}`}</h2>
        {prompt.word_limit && <span className="muted">{prompt.limit_kind === 'max' ? 'max' : 'target'} {prompt.word_limit} words</span>}
      </div>
      {cv ? (
        <details className="promptText"><summary>Show the job description</summary>{prompt.prompt_text}</details>
      ) : (
        <p className="promptText">{prompt.prompt_text}</p>
      )}

      {busy && <div className="busy"><span className="spinner" /> Assembling from your {cv ? 'CV versions' : 'library'}… this usually takes 10–60 seconds.</div>}
      {error && <p className="error">{error}</p>}
      {!gen && !busy && <button className="primary" onClick={() => onGenerate('')}>Generate</button>}

      {gen && (
        <>
          <div className="stats">
            <span className={over ? 'stat bad' : 'stat'}>{gen.word_count}{prompt.word_limit ? ` / ${prompt.word_limit}` : ''} words</span>
            {newStats.words > 0 && (
              <span className={newStats.over ? 'stat bad' : 'stat'} title={`Newly written text is limited to ${NEW_TEXT_MAX_WORDS} words (and under 15% of the answer).`}>
                {newStats.words} words newly written{newStats.over ? ' (over the limit)' : ''}
              </span>
            )}
            <span className={gen.verbatim_pct >= 90 ? 'stat good' : gen.verbatim_pct >= 70 ? 'stat' : 'stat warn'}>{gen.verbatim_pct}% verbatim</span>
            {gens.length > 1 && (
              <label className="inline">Version
                <select value={versionIdx} onChange={(e) => { setVersionIdx(Number(e.target.value)); setSelected(null); }}>
                  {gens.map((g, i) => <option key={g.id} value={i}>{gens.length - i}{g.instruction ? ` – ${g.instruction.slice(0, 30)}` : ''}</option>)}
                </select>
              </label>
            )}
          </div>

          <div className={cv ? 'answer cv' : 'answer'}>
            {gen.output.segments.map((s, i) => {
              const d = s.source_doc_id != null ? docById.get(s.source_doc_id) : undefined;
              return (
                <span key={i}>
                  {i > 0 && s.new_paragraph && <><br /><br /></>}
                  {i > 0 && !s.new_paragraph && s.line_break && <br />}
                  {i > 0 && !s.new_paragraph && !s.line_break && ' '}
                  <span
                    className={`seg ${s.kind}${selected === i ? ' sel' : ''}`}
                    style={{ ['--h' as string]: hueFor(s.source_doc_id) }}
                    title={d ? `${s.kind === 'verbatim' ? 'From' : 'Adapted from'}: ${d.title}` : 'No verified source'}
                    onClick={() => setSelected(selected === i ? null : i)}
                  >{s.text.trim()}</span>
                </span>
              );
            })}
          </div>

          <div className="legend">
            <span><i className="dot verbatim" /> exact text from your {cv ? 'CV versions' : 'library'} (color = which {cv ? 'version' : 'document'})</span>
            <span><i className="dot glue" /> edited / connective words</span>
            {!cv && <span><i className="dot new" /> newly written (a thesis or transition only)</span>}
          </div>

          {sel && (
            <div className="detail">
              <strong>{sel.kind === 'verbatim' ? 'Verbatim from' : sel.kind === 'glue' ? 'Adapted' : 'Newly written'}</strong>{' '}
              {sel.kind === 'new' ? <span className="muted">by Claude, in your application voice. It isn't from your library, so check that it only says what the text around it already says.</span> : selDoc ? <>{selDoc.title}{selDoc.type ? ` · ${selDoc.type}` : ''}{selDoc.written_at ? ` · ${selDoc.written_at}` : ''}</> : 'no verified source document'}
              {sel.kind === 'glue' && <span className="muted"> — Claude marked this as altered, or it could not be matched exactly to the cited document.</span>}
            </div>
          )}

          {gen.output.gaps.length > 0 && (
            <div className="banner warn"><strong>{cv ? 'Not shown in your CV versions:' : gen.output.missing_content ? 'Missing content, not covered by your library:' : 'Not covered by your library:'}</strong><ul>{gen.output.gaps.map((g, i) => <li key={i}>{g}</li>)}</ul></div>
          )}
          {gen.output.notes && <p className="muted notes">{gen.output.notes}</p>}
          {over && (
            <div className="banner warn">
              Over the limit by {gen.word_count - prompt.word_limit!} words.{' '}
              <button className="ghost small" disabled={busy} onClick={() => onGenerate(`The last version was ${gen.word_count} words, which is over the ${prompt.word_limit}-word maximum. Cut it to at most ${prompt.word_limit} words.`)}>Trim to limit</button>
            </div>
          )}

          <div className="row tweak">
            <input value={instr} onChange={(e) => setInstr(e.target.value)} placeholder={cv ? 'Tweak: one page, emphasise teaching, drop the older roles…' : 'Tweak: shorter, more formal, lead with the teaching…'} onKeyDown={(e) => { if (e.key === 'Enter' && !busy) { onGenerate(instr); setInstr(''); } }} />
            <button className="primary" disabled={busy} onClick={() => { onGenerate(instr); setInstr(''); }}>{instr.trim() ? 'Revise' : 'Regenerate'}</button>
          </div>
          <div className="row">
            <button className="ghost" onClick={async () => { await navigator.clipboard.writeText(gen.text); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? 'Copied ✓' : 'Copy text'}</button>
            <button className="ghost" onClick={() => setSaving({ title: '', type: '', outcome: '', body: gen.text })}>Save to library</button>
            {saved && <span className="muted">Saved ✓</span>}
          </div>

          {saving && (
            <div className="card form inner">
              <label>Final text (edit to match what you actually submitted)<textarea className="big" value={saving.body} onChange={(e) => setSaving({ ...saving, body: e.target.value })} /></label>
              <div className="grid">
                <label>Title<input value={saving.title} onChange={(e) => setSaving({ ...saving, title: e.target.value })} placeholder="defaults to application name" /></label>
                <label>Type<input value={saving.type} onChange={(e) => setSaving({ ...saving, type: e.target.value })} placeholder={cv ? 'teaching, arts admin…' : 'short answer…'} /></label>
                <label>Outcome
                  <select value={saving.outcome} onChange={(e) => setSaving({ ...saving, outcome: e.target.value })}>
                    <option value="">—</option><option>accepted</option><option>waitlisted</option><option>rejected</option><option>unknown</option>
                  </select>
                </label>
              </div>
              <div className="row">
                <button className="primary" onClick={async () => { await api(`/generations/${gen.id}/save`, { body: saving }); setSaving(null); setSaved(true); }}>Save</button>
                <button className="ghost" onClick={() => setSaving(null)}>Cancel</button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
