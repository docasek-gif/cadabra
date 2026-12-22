// Local error log. Captures uncaught errors and unhandled promise rejections,
// attaches recent breadcrumbs, and keeps the newest 200 entries on this device.
// It never touches the network.
import { getBreadcrumbs, type Breadcrumb } from './breadcrumbs';
import { addAndTrim, readAll } from './idb';

export const MAX_ENTRIES = 200;
export const APP_VERSION = '0.1.0';

export interface LogEntry {
  id?: number;
  time: string;
  kind: 'error' | 'unhandledrejection' | 'engine';
  message: string;
  stack: string;
  appVersion: string;
  userAgent: string;
  breadcrumbs: Breadcrumb[];
}

function describe(reason: unknown): { message: string; stack: string } {
  if (reason instanceof Error) return { message: reason.message, stack: reason.stack ?? '' };
  try {
    return { message: typeof reason === 'string' ? reason : JSON.stringify(reason), stack: '' };
  } catch {
    return { message: String(reason), stack: '' };
  }
}

// The last few errors are also kept in memory, so a problem report still has them when
// the device's storage can't be used.
const MAX_RECENT = 20;
let recent: LogEntry[] = [];

export function getRecentEntries(): LogEntry[] {
  return [...recent];
}

export async function recordError(kind: LogEntry['kind'], reason: unknown): Promise<void> {
  const { message, stack } = describe(reason);
  const entry: LogEntry = {
    time: new Date().toISOString(),
    kind,
    message,
    stack,
    appVersion: APP_VERSION,
    userAgent: navigator.userAgent,
    breadcrumbs: getBreadcrumbs(),
  };
  recent = [...recent.slice(1 - MAX_RECENT), entry];
  try {
    await addAndTrim(entry, MAX_ENTRIES);
  } catch {
    // Logging must never cause a second error.
  }
}

export function getEntries(): Promise<LogEntry[]> {
  return readAll<LogEntry>();
}

let installed = false;

export function installErrorLog(): void {
  if (installed) return;
  installed = true;
  window.addEventListener('error', (e) => {
    void recordError('error', e.error ?? e.message);
  });
  window.addEventListener('unhandledrejection', (e) => {
    void recordError('unhandledrejection', e.reason);
  });
}
