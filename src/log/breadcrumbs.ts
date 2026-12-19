// The last few things a person did, so an error report shows what led up to it.
export const MAX_BREADCRUMBS = 50;

export interface Breadcrumb {
  time: string;
  action: string;
}

let crumbs: Breadcrumb[] = [];

export function track(action: string): void {
  crumbs.push({ time: new Date().toISOString(), action });
  if (crumbs.length > MAX_BREADCRUMBS) crumbs = crumbs.slice(-MAX_BREADCRUMBS);
}

export function getBreadcrumbs(): Breadcrumb[] {
  return [...crumbs];
}

export function clearBreadcrumbs(): void {
  crumbs = [];
}
