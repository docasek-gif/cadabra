// The home screen: start a new build, open a file, or go back to a saved build.
import { useEffect, useRef, useState } from 'preact/hooks';
import { LESSON_LIST } from '../lessons/lessonList';
import { LessonPicture } from '../lessons/LessonPicture';
import { readProgress } from '../lessons/progress';
import {
  CheckIcon,
  CubeLogo,
  FolderIcon,
  GearIcon,
  PlusIcon,
  ShapePicture,
} from '../components/Icons';
import { ModeSwitch } from '../components/ModeSwitch';
import { ProblemButton } from '../components/ProblemButton';
import { FILE_MESSAGES, readProjectFile } from '../project/fileIO';
import type { Project, ProjectSummary } from '../project/project';
import { listProjects } from '../project/projectDb';
import { appName, type Mode } from '../state/settings';
import { friendlyDate } from './dates';

interface Props {
  mode: Mode;
  onMode: (m: Mode) => void;
  onSettings: () => void;
  onNew: () => void;
  /** Resolves to false when the build could not be opened. */
  onOpenBuild: (id: string) => Promise<boolean>;
  /** Resolves to false when the lesson could not be opened. */
  onOpenLesson: (id: string) => Promise<boolean>;
  onOpenProject: (p: Project, notice?: string) => void;
}

const TILE_COLORS = ['#3cc48d', '#ff7b54', '#7fa6f0', '#ffc94d', '#9b72ec'];
const TILE_KINDS = ['cylinder', 'box', 'sphere', 'cone', 'box'] as const;

function tileIndex(id: string): number {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % TILE_COLORS.length;
}

export function Home({
  mode,
  onMode,
  onSettings,
  onNew,
  onOpenBuild,
  onOpenLesson,
  onOpenProject,
}: Props) {
  const [builds, setBuilds] = useState<ProjectSummary[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const progress = readProgress();

  useEffect(() => {
    let alive = true;
    listProjects().then(
      (list) => alive && setBuilds([...list].sort((a, b) => b.updatedAt - a.updatedAt)),
      () => alive && setBuilds([]),
    );
    return () => {
      alive = false;
    };
  }, []);

  const onFile = async (input: HTMLInputElement) => {
    const file = input.files?.[0];
    input.value = ''; // choosing the same file again still works
    if (!file) return;
    const r = await readProjectFile(file);
    if (r.ok) onOpenProject(r.project, r.notice);
    else setNotice(FILE_MESSAGES[r.reason]);
  };

  return (
    <main class="home">
      <header class="top">
        <div class="brand">
          <CubeLogo />
          <h1 data-testid="app-name">{appName(mode)}</h1>
        </div>
        <div class="controls">
          <ProblemButton class="problem-home" />
          <ModeSwitch mode={mode} onChange={onMode} />
          <button type="button" class="icon-btn" aria-label="Settings" onClick={onSettings}>
            <GearIcon />
          </button>
        </div>
      </header>

      <section class="start-row">
        <button type="button" class="build-card" data-testid="build-new" onClick={onNew}>
          <span class="build-card-icon">
            <PlusIcon size={56} />
          </span>
          <span class="card-text">
            <strong>{mode === 'teen' ? 'New part' : 'Build!'}</strong>
            <span>
              {mode === 'teen'
                ? 'Sketch, extrude, cut: start from a plane'
                : 'Free building: an empty floor'}
            </span>
          </span>
        </button>
        <button type="button" class="open-card" onClick={() => fileInput.current?.click()}>
          <span class="open-card-icon">
            <FolderIcon size={44} />
          </span>
          <span class="card-text">
            <strong>Open</strong>
            <span>A file from your teacher</span>
          </span>
        </button>
        <input
          ref={fileInput}
          type="file"
          hidden
          data-testid="open-file"
          onChange={(e) => void onFile(e.currentTarget)}
        />
      </section>

      {notice && (
        <p class="notice" role="alert" data-testid="home-notice">
          {notice}
          <button
            type="button"
            class="notice-x"
            aria-label="Dismiss"
            onClick={() => setNotice(null)}
          >
            OK
          </button>
        </p>
      )}

      {mode === 'kid' && <h2 class="section-title">Lessons</h2>}
      {mode === 'kid' && (
        <section class="lessons" data-testid="lessons">
          {LESSON_LIST.map((l, i) => {
            const p = progress[l.id];
            const total = l.stepCount;
            const state = p?.done ? 'done' : p && p.step > 0 ? 'going' : 'new';
            return (
              <button
                type="button"
                class={`lesson-card${state === 'going' ? ' going' : ''}`}
                key={l.id}
                data-testid={`lesson-${l.id}`}
                data-state={state}
                aria-label={`${l.title}${p?.done ? ', done' : p && p.step > 0 ? `, step ${p.step + 1} of ${total}` : ''}`}
                onClick={() =>
                  void onOpenLesson(l.id).then((ok) => {
                    if (!ok) setNotice("That lesson couldn't be opened.");
                  })
                }
              >
                <span class="lesson-pic" style={{ background: l.tint }}>
                  <LessonPicture kind={l.picture} />
                  {p?.done && (
                    <span class="lesson-done" data-testid="lesson-done-badge">
                      <CheckIcon size={22} />
                    </span>
                  )}
                </span>
                <strong>
                  {i + 1} · {l.title}
                </strong>
                {state === 'going' && (
                  <span class="lesson-bar" data-testid="lesson-bar" aria-hidden="true">
                    <i style={{ width: `${Math.round(((p?.step ?? 0) / total) * 100)}%` }} />
                  </span>
                )}
              </button>
            );
          })}
        </section>
      )}

      <h2 class="section-title">My builds</h2>
      <section class="builds" data-testid="builds">
        {(builds ?? []).map((b) => {
          const i = tileIndex(b.id);
          return (
            <button
              type="button"
              class="build-tile"
              key={b.id}
              data-testid="build-tile"
              onClick={() =>
                void onOpenBuild(b.id).then((ok) => {
                  if (!ok) setNotice("That build couldn't be opened.");
                })
              }
            >
              <span class="tile-icon" style={{ background: `${TILE_COLORS[i]}33` }}>
                <ShapePicture kind={TILE_KINDS[i]!} color={TILE_COLORS[i]!} size={44} />
              </span>
              <span class="tile-text">
                <strong>{b.name}</strong>
                <span>{friendlyDate(b.updatedAt)}</span>
              </span>
            </button>
          );
        })}
        <button type="button" class="new-tile" onClick={onNew}>
          <PlusIcon size={26} /> New
        </button>
      </section>
    </main>
  );
}
