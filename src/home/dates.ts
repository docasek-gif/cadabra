// "Today", "Yesterday", "3 days ago": the way builds are dated on the home screen.

function startOfDay(t: number): number {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

export function friendlyDate(when: number, now: number = Date.now()): string {
  const days = Math.round((startOfDay(now) - startOfDay(when)) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  return new Date(when).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
