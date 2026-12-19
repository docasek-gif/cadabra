import { getEntries, type LogEntry } from './errorLog';

export function formatLog(entries: LogEntry[]): string {
  const lines = [
    'Cadabra error log',
    `Exported: ${new Date().toISOString()}`,
    `Entries: ${entries.length}`,
    'This file stays on this device unless you choose to share it.',
    '',
  ];
  for (const e of entries) {
    lines.push('='.repeat(60));
    lines.push(`${e.time}  [${e.kind}]  v${e.appVersion}`);
    lines.push(`Message: ${e.message}`);
    if (e.stack) lines.push(`Stack:\n${e.stack}`);
    lines.push(`Device: ${e.userAgent}`);
    lines.push('Recent actions (oldest first):');
    if (e.breadcrumbs.length === 0) lines.push('  (none)');
    for (const b of e.breadcrumbs) lines.push(`  ${b.time}  ${b.action}`);
    lines.push('');
  }
  if (entries.length === 0) lines.push('No errors recorded.');
  return lines.join('\n');
}

/** Saves the log as a plain text file using the browser's download. No network. */
export async function downloadLog(): Promise<void> {
  const text = formatLog(await getEntries());
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'cadabra-error-log.txt';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
