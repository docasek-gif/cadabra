// The card behind "Something went wrong": nothing is lost, tell a grown-up, save a report.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { track } from '../log/breadcrumbs';
import { formatReport, MAX_NOTE, readReport, reportFileName, reportNow } from '../log/report';
import { getReportContext } from '../log/reportContext';
import { downloadBlob } from '../project/fileIO';
import { DownloadIcon } from './Icons';
import { ProblemIcon } from './ProblemButton';
import { onProblem, type Problem } from './problemState';
import './problem.css';

export function ProblemHost() {
  const [problem, setProblem] = useState<Problem | null>(null);
  useLayoutEffect(() => onProblem(setProblem), []);
  return problem && <ProblemCard screen={problem.screen} onClose={() => setProblem(null)} />;
}

function ProblemCard({ screen, onClose }: { screen?: string; onClose: () => void }) {
  const [context] = useState(getReportContext);
  // Read once, when the card opens: what was true when the button was pressed.
  const [data, setData] = useState(() => reportNow(screen));
  const [note, setNote] = useState('');
  const [saved, setSaved] = useState(false);
  // If saving a file fails, the report is shown so it can be copied by hand.
  const [text, setText] = useState<string | null>(null);
  const card = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    void readReport(data).then((full) => alive && setData(full));
    return () => {
      alive = false;
    };
  }, []);

  // While the card is open, keys belong to it: none may delete or undo things behind it.
  useLayoutEffect(() => {
    const before = document.activeElement;
    card.current?.focus();
    const keys = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', keys, true);
    return () => {
      window.removeEventListener('keydown', keys, true);
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, []);

  const unsaved = (() => {
    try {
      return context.build()?.saveStatus === 'failed';
    } catch {
      return false;
    }
  })();

  const save = () => {
    track('save problem report');
    let report = '';
    try {
      report = formatReport(data, note);
      downloadBlob(new Blob([report], { type: 'text/plain' }), reportFileName(data.when));
      setSaved(true);
    } catch {
      setText(report || 'The report could not be made.');
    }
  };

  return (
    <div class="problem-back" role="dialog" aria-modal="true" aria-label="Something went wrong">
      <div class="problem-card" ref={card} tabIndex={-1} data-testid="problem-card">
        <span class="problem-face">
          <ProblemIcon size={40} />
        </span>
        <h2>Something went wrong</h2>
        <p data-testid="problem-safe">
          {unsaved
            ? "Your newest change isn't saved yet. Keep the app open."
            : 'Your work is saved. Nothing is lost.'}
        </p>
        <p class="problem-tell">
          {context.teen
            ? 'Save a report for a grown-up or the app maker.'
            : 'Tell a grown-up something broke.'}
        </p>
        {context.teen && (
          <label class="problem-note">
            <span>What were you trying to do? (you can skip this)</span>
            <textarea
              rows={3}
              maxLength={MAX_NOTE}
              value={note}
              onInput={(e) => setNote(e.currentTarget.value)}
            />
          </label>
        )}
        {saved && (
          <p class="problem-done" role="status">
            Report saved. Give the file to a grown-up.
          </p>
        )}
        {text !== null && (
          <label class="problem-note">
            <span role="alert">The file couldn't be saved. A grown-up can copy this:</span>
            <textarea rows={6} readOnly value={text} />
          </label>
        )}
        <div class="problem-btns">
          <button type="button" class="problem-save" onClick={save}>
            <DownloadIcon /> Save report
          </button>
          <button type="button" class="problem-close" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
