import { lazy, Suspense } from 'preact/compat';
import { useEffect, useState } from 'preact/hooks';
import { CubeLogo } from './components/Icons';
import { SettingsPanel } from './components/SettingsPanel';
import { Home } from './home/Home';
import { track } from './log/breadcrumbs';
import { recordError } from './log/errorLog';
import { setReportContext } from './log/reportContext';
import type { ProjectEditor } from './project/editor';
import { noteClosed } from './project/session';
import { scanForDrawnShapes } from './lessons/drawScan';
import {
  openBuild,
  reopenLastBuild,
  startImportedBuild,
  startLesson,
  startNewBuild,
} from './project/launch';
import {
  loadSettings,
  saveSettings,
  appName,
  type Mode,
  type Settings,
  type Unit,
} from './state/settings';

// The workspace holds the 3D view and the CAD engine, so it loads only when a build opens.
const loadWorkspace = () => import('./workspace/Workspace');
const Workspace = lazy(loadWorkspace);
// Cadabra Teen's workspace is its own chunk, loaded only in teen mode.
const loadTeen = () => import('./teen/TeenWorkspace');
const TeenWorkspace = lazy(loadTeen);

/** Teen mode opens builds in the teen workspace, except lesson builds (they are kid lessons). */
function inTeen(mode: Mode, e: ProjectEditor): boolean {
  return mode === 'teen' && !e.project.guide;
}

export function App() {
  const [settings, setSettings] = useState(loadSettings);
  const [showSettings, setShowSettings] = useState(false);
  // undefined = still checking where the child left off; null = home screen.
  const [editor, setEditor] = useState<ProjectEditor | null | undefined>(undefined);
  // Something a file left out (damaged instructions); shown once in the build it opened.
  const [openNotice, setOpenNotice] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.dataset.mode = settings.mode;
    document.title = appName(settings.mode);
  }, [settings]);

  // At launch: reopen the build that was open last time (crash recovery), else home.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      // Whatever goes wrong here, the child must not be left looking at the splash.
      const e = await reopenLastBuild().catch((err: unknown) => {
        void recordError('error', err);
        noteClosed();
        return null;
      });
      if (e) void (inTeen(loadSettings().mode, e) ? loadTeen() : loadWorkspace()); // start fetching right away
      if (cancelled) void e?.close();
      else setEditor(e);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Once: has this child drawn shapes before? (Then Draw stays open for them.)
  useEffect(() => {
    void scanForDrawnShapes();
  }, []);

  // Save to the device right away, inside the tap itself. Waiting for the screen to
  // redraw first could lose the change if the app is closed or reloaded just after.
  const update = (next: Settings) => {
    saveSettings(next);
    setSettings(next);
  };
  const setMode = (mode: Mode) => {
    track(`mode: ${mode}`);
    setOpenNotice(null); // the other workspace doesn't show it a second time
    update({ ...settings, mode });
  };
  const setUnit = (unit: Unit) => {
    track(`unit: ${unit}`);
    update({ ...settings, unit });
  };

  const setPrinter = (printer: string) => {
    track(`printer: ${printer}`);
    update({ ...settings, printer });
  };

  const setDrawUnlocked = (drawUnlocked: boolean) => {
    track(`draw unlocked by grown-up: ${drawUnlocked}`);
    update({ ...settings, drawUnlocked });
  };

  const show = (e: ProjectEditor | null, notice: string | null = null) => {
    if (e) void (inTeen(settings.mode, e) ? loadTeen() : loadWorkspace());
    setOpenNotice(notice);
    setEditor(e);
  };

  const teen = editor ? inTeen(settings.mode, editor) : settings.mode === 'teen';
  setReportContext({
    teen,
    screen:
      editor === undefined
        ? 'Starting up'
        : editor
          ? teen
            ? 'Cadabra Teen workspace'
            : 'Kid workspace'
          : showSettings
            ? 'Settings'
            : 'Home',
    build: () => editor?.snapshot ?? null,
  });

  if (editor === undefined) {
    return (
      <main class="splash" aria-label="Starting">
        <CubeLogo />
      </main>
    );
  }

  if (editor) {
    return (
      <Suspense
        fallback={
          <main class="splash" aria-label="Opening your build">
            <CubeLogo />
          </main>
        }
      >
        {inTeen(settings.mode, editor) ? (
          <TeenWorkspace
            key={`teen-${editor.project.id}`}
            editor={editor}
            unit={settings.unit}
            printerId={settings.printer}
            notice={openNotice}
            onHome={() => show(null)}
            onMode={setMode}
            onUnit={setUnit}
          />
        ) : (
          <Workspace
            key={editor.project.id}
            editor={editor}
            unit={settings.unit}
            printerId={settings.printer}
            drawUnlocked={settings.drawUnlocked}
            notice={openNotice}
            onHome={() => show(null)}
            onTeen={editor.project.guide ? undefined : () => setMode('teen')}
          />
        )}
      </Suspense>
    );
  }

  return (
    <>
      <Home
        mode={settings.mode}
        onMode={setMode}
        onSettings={() => {
          track('open settings');
          setShowSettings(true);
        }}
        onNew={() => show(startNewBuild())}
        onOpenBuild={async (id) => {
          const e = await openBuild(id);
          if (e) show(e);
          return e !== null;
        }}
        onOpenLesson={async (id) => {
          const e = await startLesson(id);
          if (e) show(e);
          return e !== null;
        }}
        onOpenProject={(p, notice) => show(startImportedBuild(p), notice ?? null)}
      />
      {showSettings && (
        <SettingsPanel
          unit={settings.unit}
          onUnit={setUnit}
          printer={settings.printer}
          onPrinter={setPrinter}
          drawUnlocked={settings.drawUnlocked}
          onDrawUnlocked={setDrawUnlocked}
          onClose={() => {
            track('close settings');
            setShowSettings(false);
          }}
        />
      )}
    </>
  );
}
