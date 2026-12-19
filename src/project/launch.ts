// Opening builds from the screens: at launch (reopen where the child left off),
// from the list of builds, and from a file. Keeps the session record in step.
import { track } from '../log/breadcrumbs';
import { recordError } from '../log/errorLog';
import type { FeatureTree } from '../model/featureTree';
import { ProjectEditor, defaultDeps, type EditorDeps } from './editor';
import type { Project } from './project';
import { decideReopen, noteClosed, noteOpening } from './session';

/**
 * At launch: the build that was open last time, or null for the home screen.
 * If opening that build crashed the app twice, it is not tried again (no loop).
 */
export async function reopenLastBuild(
  deps: EditorDeps = defaultDeps,
): Promise<ProjectEditor | null> {
  const d = decideReopen();
  if (d.action === 'home') return null;
  if (d.action === 'gave-up') {
    void recordError(
      'error',
      `Build ${d.projectId} crashed the app while opening; not reopening it`,
    );
    noteClosed();
    return null;
  }
  return openBuild(d.projectId, deps);
}

/** Open a saved build, or null if it can't be opened (the reason is logged). */
export async function openBuild(
  id: string,
  deps: EditorDeps = defaultDeps,
): Promise<ProjectEditor | null> {
  track(`open build ${id}`);
  noteOpening(id);
  const r = await ProjectEditor.open(id, deps);
  if (r.ok) return r.editor;
  void recordError('error', `Build ${id} could not be opened: ${r.reason}`);
  noteClosed();
  return null;
}

export function startNewBuild(
  opts: { name?: string; tree?: FeatureTree } = {},
  deps: EditorDeps = defaultDeps,
): ProjectEditor {
  const e = ProjectEditor.create(opts, deps);
  track(`new build ${e.project.id}`);
  noteOpening(e.project.id);
  return e;
}

export function startImportedBuild(p: Project, deps: EditorDeps = defaultDeps): ProjectEditor {
  const e = ProjectEditor.adopt(p, deps);
  track(`imported build ${e.project.id}`);
  noteOpening(e.project.id);
  return e;
}

/** Back to the home screen: save what's left; nothing to reopen next launch. */
export async function closeBuild(e: ProjectEditor): Promise<void> {
  track('close build');
  noteClosed();
  await e.close();
}
