# Cadabra: project rules for Claude

Free, open-source (MIT) CAD app for kids. **Cadabra** = kid mode (ages 7-10). **Cadabra Teen** = teen mode.
Plan: `docs/SPEC.md`. Screen designs: `docs/mockups/`.

## Current milestone

**Milestone 1 (Setup): complete.** Not yet pushed to GitHub. Milestone 2 (engine core) has NOT started: it needs the owner's go-ahead and approval to add replicad and replicad-opencascadejs.

## Rules

- No analytics, accounts, ads, or runtime network calls. Everything works in airplane mode after the first load. Errors go to a local log only.
- Reliability over features: kids never lose work and never get stuck.
- Touch targets at least 48px. Icon-first, few words.
- Keep it lightweight; report bundle size at the end of each milestone.
- Ask before adding dependencies or making large decisions. Explain in plain language: the owner is not a professional developer.
- Small, clear commits. Stop at the end of each milestone and report: what works, how to try it on each device, what is unfinished.
- Commit author is `docasek-gif <docasek-gif@users.noreply.github.com>` (repo-local config). Do not push without being asked.

## Decisions so far

- Stack: Vite + TypeScript (strict) + Preact; ESLint + Prettier.
- PWA via `vite-plugin-pwa` (Workbox). `registerType: 'prompt'`: updates wait until the app is closed and reopened. `base: './'` so it works under any GitHub Pages path.
- Font: Fredoka Bold, self-hosted in `public/fonts/` (SIL OFL, license alongside). No Google Fonts links.
- Settings (mode, units; default inches) in localStorage. Error log in IndexedDB (last 200 entries, each with last 50 breadcrumbs), exported as a plain .txt via Settings > Grown-up.
- IndexedDB is a tiny hand-written helper (`src/log/idb.ts`), not a library.
- Tests: Vitest (+ jsdom, fake-indexeddb) for units; Playwright smoke tests in Chromium and WebKit run against the production build (the service worker only exists there).
- Hosting: GitHub Pages via `.github/workflows/deploy.yml` (tests, then deploy on push to main). Repo: https://github.com/docasek-gif/cadabra
- Dev-only extras added with the tooling: `@eslint/js`, `globals`, `typescript-eslint`, `eslint-config-prettier`.

## Commands

- `npm run dev`: dev server (no service worker)
- `npm run build`: typecheck + production build into `dist/`
- `npm run preview`: serve `dist/` at http://localhost:4173 (test install/offline here)
- `npm run lint` / `npm run typecheck` / `npm run format`
- `npm test`: Vitest unit tests
- `npm run test:e2e`: Playwright (builds and serves first). One-time: `npx playwright install chromium webkit`
- `npm run icons`: regenerate PNG icons from `public/icons/icon.svg`
- Deploy: push to `main`. One-time: GitHub repo Settings > Pages > Source: GitHub Actions.

## Layout

`src/App.tsx` home screen; `src/components/` UI; `src/state/settings.ts`; `src/log/` error log, breadcrumbs, export; `tests/unit`, `tests/e2e`.
