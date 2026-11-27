import { useEffect, useRef, useState } from 'react';
import { api } from './api.ts';

interface Question { prompt_id: number; question: string; why: string }
interface InterviewData { intro: string; questions: Question[] }
interface Saved { interview: InterviewData; answers: string[] }

const key = (applicationId: number) => `appception.interview.${applicationId}`;

function load(applicationId: number): Saved | null {
  try {
    const raw = localStorage.getItem(key(applicationId));
    return raw ? (JSON.parse(raw) as Saved) : null;
  } catch {
    return null;
  }
}

/** Browser speech recognition (Chrome). Null where it isn't available. */
const SpeechRecognitionCtor: any = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition ?? null;

/**
 * Asks the writer questions about what an application is missing, by typing or dictation.
 * Answers are saved into the library and the application is regenerated with them (onSubmit).
 */
export function Interview(props: {
  applicationId: number;
  /** Save the answers and regenerate; resolves when both are done. */
  onSubmit: (answers: { prompt_id: number; question: string; answer: string }[]) => Promise<void>;
  onClose: () => void;
}) {
  const { applicationId, onSubmit, onClose } = props;
  const [data, setData] = useState<InterviewData | null>(() => load(applicationId)?.interview ?? null);
  const [answers, setAnswers] = useState<string[]>(() => load(applicationId)?.answers ?? []);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [listeningIdx, setListeningIdx] = useState<number | null>(null);
  const [interim, setInterim] = useState('');
  const recognizer = useRef<any>(null);
  const targetIdx = useRef<number | null>(null);

  useEffect(() => {
    if (!data && !loading) begin();
    return () => recognizer.current?.abort();
  }, []);

  useEffect(() => {
    if (!data) return;
    try { localStorage.setItem(key(applicationId), JSON.stringify({ interview: data, answers })); } catch { /* storage unavailable */ }
  }, [data, answers]);

  async function begin() {
    setLoading(true);
    setError('');
    try {
      const d = await api<InterviewData>(`/applications/${applicationId}/interview`, { body: {} });
      setData(d);
      setAnswers(d.questions.map(() => ''));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  const setAnswer = (i: number, text: string) => setAnswers((a) => a.map((x, j) => (j === i ? text : x)));
  const append = (i: number, text: string) =>
    setAnswers((a) => a.map((x, j) => (j === i ? x + (x && !/\s$/.test(x) ? ' ' : '') + text.trim() : x)));

  function stopDictation() {
    recognizer.current?.stop();
  }

  function startDictation(i: number) {
    stopDictation();
    setError('');
    const r = new SpeechRecognitionCtor();
    r.continuous = true;
    r.interimResults = true;
    r.lang = navigator.language || 'en-US';
    targetIdx.current = i;
    r.onresult = (e: any) => {
      let fin = '';
      let live = '';
      for (let k = e.resultIndex; k < e.results.length; k++) {
        const t = e.results[k][0].transcript;
        if (e.results[k].isFinal) fin += t;
        else live += t;
      }
      if (fin && targetIdx.current != null) append(targetIdx.current, fin);
      setInterim(live);
    };
    r.onerror = (e: any) => {
      setError(
        e.error === 'not-allowed' || e.error === 'service-not-allowed'
          ? 'The browser blocked the microphone. Allow it for this site, or use macOS Dictation (press Fn twice) in the box.'
          : e.error === 'no-speech'
            ? ''
            : `Dictation stopped (${e.error}). You can also use macOS Dictation (press Fn twice) in the box.`,
      );
    };
    r.onend = () => {
      setListeningIdx((cur) => (cur === i ? null : cur));
      setInterim('');
    };
    recognizer.current = r;
    r.start();
    setListeningIdx(i);
  }

  async function submit() {
    if (!data) return;
    stopDictation();
    setSubmitting(true);
    setError('');
    try {
      await onSubmit(
        data.questions.map((q, i) => ({ prompt_id: q.prompt_id, question: q.question, answer: answers[i] ?? '' })).filter((a) => a.answer.trim()),
      );
      try { localStorage.removeItem(key(applicationId)); } catch { /* ignore */ }
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setSubmitting(false);
    }
  }

  const answered = answers.filter((a) => a.trim()).length;

  return (
    <div className="card interview">
      <div className="row between">
        <h2>Interview</h2>
        <button className="ghost small" onClick={() => { stopDictation(); onClose(); }} disabled={submitting}>Close (answers are kept)</button>
      </div>

      {loading && <div className="busy"><span className="spinner" /> Working out what to ask you… this usually takes 15–60 seconds.</div>}
      {error && <p className="error">{error}</p>}
      {!data && !loading && <button className="primary" onClick={begin}>Try again</button>}

      {data && (
        <>
          <p>{data.intro}</p>
          <p className="muted">
            Answer in your own words, out loud or typed, as many as you can. Rough is fine: your answers are saved to your library as-is, and the application is
            rewritten using them. Skip any you don't want to answer.
          </p>
          {data.questions.map((q, i) => (
            <div className="q" key={i}>
              <h3>{i + 1}. {q.question}</h3>
              <p className="why">{q.why}</p>
              <textarea
                value={answers[i] ?? ''}
                onChange={(e) => setAnswer(i, e.target.value)}
                disabled={submitting}
                placeholder="Type your answer, or press Dictate and talk."
              />
              <div className="row">
                {SpeechRecognitionCtor ? (
                  listeningIdx === i ? (
                    <button className="ghost small" onClick={stopDictation}>■ Stop dictating</button>
                  ) : (
                    <button className="ghost small" disabled={submitting} onClick={() => startDictation(i)}>🎙 Dictate</button>
                  )
                ) : (
                  <span className="muted">Dictation isn't available in this browser. On a Mac, press Fn twice to use system Dictation in the box.</span>
                )}
                {listeningIdx === i && <span className="listening">Listening… {interim && <span className="interim">{interim}</span>}</span>}
              </div>
            </div>
          ))}
          <p className="muted">Dictation uses your browser's speech recognition. In Chrome, that sends the audio to Google to be transcribed. Typing, or macOS Dictation, avoids that.</p>
          <div className="row">
            <button className="primary" disabled={submitting || answered === 0} onClick={submit}>
              {submitting ? 'Rewriting with your answers…' : `Add ${answered || ''} answer${answered === 1 ? '' : 's'} and rewrite`}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
