// Grown-up tool: make a teacher file. Type a title and a few steps, pick a build to start
// from (or an empty floor), and save a .cadabra file. A child opens it with "Open" and sees
// the steps in the same step card the lessons use.
import { useEffect, useState } from 'preact/hooks';
import {
  MAX_STEP_TEXT,
  MAX_TEACHER_STEPS,
  MAX_TEACHER_TITLE,
  readTeacher,
  teacherGuide,
} from '../lessons/guideData';
import { track } from '../log/breadcrumbs';
import { downloadBlob } from '../project/fileIO';
import { fileNameFor, newProject, projectToFile, type ProjectSummary } from '../project/project';
import { getProject, listProjects } from '../project/projectDb';
import { DownloadIcon, PlusIcon } from './Icons';

export function TeacherMaker() {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [steps, setSteps] = useState(['', '', '']);
  const [builds, setBuilds] = useState<ProjectSummary[]>([]);
  const [from, setFrom] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    listProjects().then(
      (l) => setBuilds([...l].sort((a, b) => b.updatedAt - a.updatedAt)),
      () => setBuilds([]),
    );
  }, [open]);

  const save = async () => {
    const t = readTeacher({ title, steps: steps.map((text) => ({ text })) });
    if (!t.ok) {
      setMsg('Write at least one step first.');
      return;
    }
    const base = (from ? await getProject(from).catch(() => null) : null) ?? newProject();
    const named = { ...base, name: t.teacher.title };
    const file = { ...named, guide: teacherGuide(t.teacher, base.tree) };
    track('make teacher file');
    downloadBlob(new Blob([projectToFile(file)], { type: 'application/json' }), fileNameFor(file));
    setMsg('Saved! Give the file to your students and they tap Open.');
  };

  if (!open) {
    return (
      <button
        type="button"
        class="big-btn"
        data-testid="teacher-open"
        onClick={() => setOpen(true)}
      >
        Make a teacher file
      </button>
    );
  }
  return (
    <div class="teacher-form" data-testid="teacher-form">
      <label>
        Title
        <input
          value={title}
          maxLength={MAX_TEACHER_TITLE}
          data-testid="teacher-title"
          onInput={(e) => setTitle(e.currentTarget.value)}
        />
      </label>
      <label>
        Start from
        <select value={from} onChange={(e) => setFrom(e.currentTarget.value)}>
          <option value="">An empty floor</option>
          {builds.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </label>
      {steps.map((s, i) => (
        <label key={i}>
          Step {i + 1}
          <input
            value={s}
            maxLength={MAX_STEP_TEXT}
            data-testid={`teacher-step-${i}`}
            onInput={(e) => setSteps(steps.map((x, j) => (j === i ? e.currentTarget.value : x)))}
          />
        </label>
      ))}
      {steps.length < MAX_TEACHER_STEPS && (
        <button type="button" class="big-btn" onClick={() => setSteps([...steps, ''])}>
          <PlusIcon size={22} /> Add a step
        </button>
      )}
      <button type="button" class="big-btn" data-testid="teacher-save" onClick={() => void save()}>
        <DownloadIcon /> Save the file
      </button>
      {msg && (
        <p class="hint" role="status" data-testid="teacher-msg">
          {msg}
        </p>
      )}
    </div>
  );
}
