// Project files: save a build as a file, and open one (for example a teacher's
// starter file). Uses the browser's own download and file picker; no network.
import { track } from '../log/breadcrumbs';
import {
  MAX_FILE_BYTES,
  READ_MESSAGES,
  fileNameFor,
  projectFromFile,
  projectToFile,
  type Project,
  type ReadFailure,
} from './project';

/** Hand a file to the browser's own download (also works on iPad). */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoke later: Safari starts the download after this function returns.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function downloadProject(p: Project): void {
  track('export build');
  downloadBlob(new Blob([projectToFile(p)], { type: 'application/json' }), fileNameFor(p));
}

export type FileFailure = ReadFailure | 'too-big' | 'unreadable';

export const FILE_MESSAGES: Record<FileFailure, string> = {
  ...READ_MESSAGES,
  'too-big': 'This file is too big to be a Cadabra file.',
  unreadable: "This file couldn't be read. Try again.",
};

export type FileResult =
  { ok: true; project: Project; notice?: string } | { ok: false; reason: FileFailure };

/** Read a chosen file. Never throws: a bad file gives a reason with a child-safe message. */
export async function readProjectFile(file: Blob & { name?: string }): Promise<FileResult> {
  track(`open file (${file.size} bytes)`);
  if (file.size > MAX_FILE_BYTES) return { ok: false, reason: 'too-big' };
  let text: string;
  try {
    text = await file.text();
  } catch {
    return { ok: false, reason: 'unreadable' };
  }
  return projectFromFile(text);
}
