// The problem report behind the "Something went wrong" button: one plain text file with
// a summary a grown-up can read on top and the error log underneath. It is made on the
// device and saved as a download; nothing is sent anywhere. Because it is used when
// things are already broken, nothing here ever throws: what can't be read is left out.
import { loadSettings } from '../state/settings';
import { getBreadcrumbs, type Breadcrumb } from './breadcrumbs';
import { APP_VERSION, getEntries, getRecentEntries, type LogEntry } from './errorLog';
import { formatLog } from './exportLog';
import { getReportContext } from './reportContext';

/** How long to wait for the stored log before making the report without it. */
export const LOG_WAIT_MS = 2000;
export const MAX_NOTE = 500;

export interface ReportData {
  when: Date;
  mode: string;
  units: string;
  device: string;
  screen: string;
  build: string[];
  entries: LogEntry[];
  /** False when the stored log couldn't be read: `entries` are then only this visit's. */
  logRead: boolean;
  crumbs: Breadcrumb[];
}

function safe<T>(get: () => T, otherwise: T): T {
  try {
    return get();
  } catch {
    return otherwise;
  }
}

/** "iPad · Safari 17", as far as the browser says. The raw text is in the details. */
export function describeDevice(ua: string, touchPoints = 0): string {
  const device = /iPad/.test(ua)
    ? 'iPad'
    : /iPhone/.test(ua)
      ? 'iPhone'
      : /Silk|Kindle|KF[A-Z]{2,}/.test(ua)
        ? 'Fire tablet'
        : /Android/.test(ua)
          ? 'Android'
          : /Windows/.test(ua)
            ? 'Windows PC'
            : /Macintosh/.test(ua)
              ? // iPads say they are Macs; Macs have no touch screen.
                touchPoints > 1
                ? 'iPad'
                : 'Mac'
              : /CrOS/.test(ua)
                ? 'Chromebook'
                : /Linux/.test(ua)
                  ? 'Linux computer'
                  : 'Unknown device';
  const browsers: [string, RegExp][] = [
    ['Silk', /Silk\/(\d+)/],
    ['Edge', /Edg(?:e|A|iOS)?\/(\d+)/],
    ['Firefox', /(?:Firefox|FxiOS)\/(\d+)/],
    ['Chrome', /(?:Chrome|CriOS)\/(\d+)/],
    ['Safari', /Version\/(\d+).*Safari/],
  ];
  for (const [name, re] of browsers) {
    const m = re.exec(ua);
    if (m) return `${device} · ${name} ${m[1]}`;
  }
  return device;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function counted(items: { kind: string }[]): string {
  const counts = new Map<string, number>();
  for (const i of items) counts.set(i.kind, (counts.get(i.kind) ?? 0) + 1);
  return [...counts].map(([k, n]) => `${k} ${n}`).join(', ');
}

/** The open build in a few numbers. Its name, but nothing that is in it. */
function buildFacts(): string[] {
  const open = getReportContext().build();
  if (!open) return ['Open build: none'];
  const { project, saveStatus } = open;
  const out = [`Open build: "${project.name}"`];
  const add = (line: () => string | null) => {
    const l = safe(line, null);
    if (l) out.push(`  ${l}`);
  };
  const { tree } = project;
  add(() => {
    const holes = tree.features.filter((f) => f.mode === 'hole').length;
    const kinds = counted(tree.features);
    return `Shapes: ${tree.features.length}${kinds ? ` (${kinds}; holes ${holes})` : ''}`;
  });
  add(() => (tree.teen?.length ? `Teen steps: ${tree.teen.length} (${counted(tree.teen)})` : null));
  add(() =>
    tree.rollback !== undefined ? `Rollback bar: ${tree.rollback} steps are built` : null,
  );
  add(() => (tree.draft ? 'A drawing is half done' : null));
  add(() =>
    project.guide
      ? `Following: ${project.guide.lessonId ?? 'teacher steps'}, step ${project.guide.step + 1}`
      : null,
  );
  add(() => `Undo steps kept: ${project.past.length}`);
  add(() => `Saving: ${saveStatus}`);
  return out;
}

/** Everything that can be read at once. The stored log is added by `readReport`. */
export function reportNow(screen?: string): ReportData {
  const context = getReportContext();
  const settings = safe(loadSettings, null);
  return {
    when: new Date(),
    mode: context.teen ? 'Teen' : 'Kid',
    units: settings?.unit === 'mm' ? 'millimeters' : 'inches',
    device: safe(
      () =>
        `${describeDevice(navigator.userAgent, navigator.maxTouchPoints)} · screen ${window.innerWidth}×${window.innerHeight}`,
      'Unknown device',
    ),
    screen: screen ?? context.screen,
    build: safe(buildFacts, ['Open build: could not be read']),
    entries: safe(getRecentEntries, []),
    logRead: false,
    crumbs: safe(getBreadcrumbs, []),
  };
}

/** `data` with the log stored on this device, if it can be read in time. Never rejects. */
export async function readReport(data: ReportData, waitMs = LOG_WAIT_MS): Promise<ReportData> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const entries = await Promise.race([
      getEntries(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('the log did not answer')), waitMs);
      }),
    ]);
    return { ...data, entries, logRead: true };
  } catch {
    return data;
  } finally {
    clearTimeout(timer);
  }
}

const two = (n: number) => String(n).padStart(2, '0');
const day = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const clock = (d: Date) => `${two(d.getHours())}:${two(d.getMinutes())}`;

export function reportFileName(when: Date): string {
  return `cadabra-report-${day(when)}-${clock(when).replace(':', '')}.txt`;
}

const KINDS: Record<LogEntry['kind'], string> = {
  error: 'the app',
  unhandledrejection: 'the app (in the background)',
  engine: 'the 3D engine',
};

function latestError(entries: LogEntry[]): string {
  const last = entries.at(-1);
  if (!last) return 'Latest error: none';
  const when = new Date(last.time);
  const at = Number.isNaN(when.getTime()) ? '' : `${day(when)} ${clock(when)}, `;
  let message = String(last.message).split('\n')[0]!.trim() || '(no message)';
  if (message.length > 160) message = `${message.slice(0, 159)}…`;
  return `Latest error: ${at}${KINDS[last.kind] ?? 'the app'} reported "${message}".`;
}

/** The log as text; a damaged entry is shown raw and doesn't spoil the others. */
function details(entries: LogEntry[]): string {
  try {
    return formatLog(entries);
  } catch {
    return entries.map((e) => safe(() => JSON.stringify(e), '(unreadable entry)')).join('\n');
  }
}

export function formatReport(data: ReportData, note = ''): string {
  const { entries } = data;
  const words = note.trim().slice(0, MAX_NOTE);
  const count = (kind: LogEntry['kind']) => entries.filter((e) => e.kind === kind).length;
  const engine = safe(() => count('engine'), 0);
  const lines = [
    'Cadabra problem report',
    'Someone pressed "Something went wrong". This file stays on this device unless you share it.',
    '',
    'SUMMARY',
    safe(() => `When: ${day(data.when)} ${clock(data.when)}`, 'When: unknown'),
    `Version: Cadabra ${APP_VERSION}`,
    `Mode: ${data.mode}`,
    `Units: ${data.units}`,
    `Device: ${data.device}`,
    `Screen: ${data.screen}`,
    ...data.build,
    entries.length === 0
      ? 'Errors on record: none'
      : `Errors on record: ${entries.length} (app ${entries.length - engine}, 3D engine ${engine})`,
    safe(() => latestError(entries), 'Latest error: could not be read'),
  ];
  if (!data.logRead) {
    lines.push(
      `The error log on this device couldn't be read; ${plural(entries.length, 'error')} since the app was opened ${entries.length === 1 ? 'is' : 'are'} listed.`,
    );
  }
  if (words) lines.push('', 'What I was trying to do:', words);
  lines.push('', '', 'TECHNICAL DETAILS', '');
  lines.push(safe(() => `Browser: ${navigator.userAgent}`, 'Browser: unknown'));
  lines.push('', 'Steps just before the button was pressed (oldest first):');
  if (data.crumbs.length === 0) lines.push('  (none)');
  for (const c of data.crumbs) lines.push(`  ${c.time}  ${c.action}`);
  lines.push('', details(entries));
  return lines.join('\n');
}
