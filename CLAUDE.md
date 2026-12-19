# Cadabra: project rules for Claude

Free, open-source (MIT) CAD app for kids. **Cadabra** = kid mode (ages 7-10). **Cadabra Teen** = teen mode.
Plan: `docs/SPEC.md`. Screen designs: `docs/mockups/`.

## Current milestone

**Milestones 1 and 2: complete** (M2 pushed, CI green, tagged `m2-done`).
**Milestone 3 (Saving and undo): in progress** on branch `milestone-3-saving` (not pushed).
The owner is away and asked Claude to work through the milestones alone, one branch per
milestone, merging to `main` and tagging `mN-done` only when unit + Playwright tests and the
build pass. **Do not push until the owner says so.**

M3 status: data layer done and unit-tested (`src/project/`). Next: wire it into the `?dev`
page (undo/redo buttons, builds list, export/open file, save status), Playwright tests, then
gate, merge, tag.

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

### Engine (Milestone 2)

- Runtime deps: `replicad`, `replicad-opencascadejs` (single-threaded build; the multi-threaded one needs headers GitHub Pages can't send), `three`. Dev: `@types/three`.
- Feature tree (`src/model/featureTree.ts`): plain JSON `{ version: 1, features }`, shared by kid and teen mode. Kinds: box, cylinder, sphere, cone; each has `mode: 'solid' | 'hole'` and `position` = **center of the shape's bottom**. **Z is up.**
- **All lengths stored in mm.** Inches are display only (`src/model/units.ts`: kid "2 ¾ in", teen "0.875 in", quarter-inch snapping).
- **Combine rule (owner's choice): all solids are joined, then every hole cuts all of them, regardless of order** (Tinkercad-like). Teen mode's ordered extrude/cut (Milestone 8) will be separate feature kinds.
- `validate.ts` checks every number before the kernel sees it (0.1 mm–2000 mm sizes, positions within 10 m, damaged data). Errors are `{ featureId, code, message, detail? }`: `message` is child-safe, `detail` is technical and only for the log.
- `src/engine/core.ts` `buildTree()` never throws; it is pure (no DOM/worker) so Node tests run the real WASM kernel. Shapes are built one at a time so a kernel failure names its feature. An empty result (all cut away, or no solids) is a normal empty model, not an error. Free every OpenCascade object (`.delete()`); fuse/cut do not free their inputs, `translate` does.
- Kernel quirks found: no cone primitive in this OCCT build (cones are a revolved profile); zero-size cylinders/spheres "build" with zero volume (so every shape must have volume > 0); a bounding box of an empty shape throws; kernel exceptions are `WebAssembly.Exception`, readable via `oc.getExceptionMessage`.
- Last good model: `src/engine/lastGood.ts`; a failed rebuild never replaces what's shown.
- Worker (`engine.worker.ts`) + client (`client.ts`): newest tree wins; a build that crashes/hangs (30 s) the worker gets a fresh worker and is reported as failed, keeping the last good model; only an engine that can't start shows "Something went wrong" + Try again. Engine problems are logged with kind `engine`.
- **The worker downloads the .wasm itself via the loader's `instantiateWasm` hook with `cache: 'no-store'`.** Otherwise it collides with the service worker precaching the same file (`net::ERR_CACHE_WRITE_FAILURE`), which kills offline support. This loader ignores `wasmBinary` despite its types.
- Workbox precaches `.wasm` (`maximumFileSizeToCacheInBytes` 30 MB). The home screen never loads Three.js or the engine; the 3D view and `?dev` page are a separate chunk.
- 3D view (`src/view/Viewer.ts`): Z-up, OrbitControls (mouse + touch), grid 1 in / 10 mm, ground patch at the model's bottom, renders on demand only.
- `?dev` page (`src/dev/DevPage.tsx`) is temporary; `window.__cadabraDev` exposes `countModelPixels()` and `snapshot()` for the Playwright tests.
- Measured on this PC: engine 22.9 MB raw / 7.3 MB gzip; engine start ~0.8 s locally; pencil cup build ~140 ms cold, 15–26 ms warm; WASM memory 100 MB and flat (200-rebuild stress test checks it).

### Saving and undo (Milestone 3)

- `src/project/`: `history.ts` (pure undo/redo, max 100 steps, `mergeKey` joins a burst such as one drag into one step), `project.ts` (Project record + `readProject()` which checks and repairs anything read back), `projectDb.ts` (IndexedDB `cadabra-projects`: `projects` + `summaries` stores written in one transaction), `journal.ts`, `session.ts`, `editor.ts` (`ProjectEditor`: the open build), `fileIO.ts`, `launch.ts`.
- Every change: undo history → crash journal (localStorage `cadabra.journal.v1`, synchronous, before the tap returns) → IndexedDB save (newest wins, failed saves retried every 3 s, first failure logged). Each change bumps `rev`; on open, the journal copy wins if its `rev` is higher (app closed mid-save).
- Damaged data: a project whose newest tree is unusable falls back to its newest good undo step; shapes with bad sizes are kept (engine explains); unknown kinds/structure = unusable.
- Session (`cadabra.session.v1`): the open build is reopened at launch; if opening it crashed twice in a row (`failedOpens` never cleared by `noteSettled()`), the app goes home instead and logs it.
- Project files: `.cadabra` (JSON with `app: 'Cadabra'`, `format: 1`, history included, device id left out). Opening a file always makes a new build. Max 10 MB. File picker has no `accept` filter (iPad greys out unknown extensions); bad files get a child-safe message.

## Decisions made while owner was away

- M3: crash journal in localStorage on top of IndexedDB, because IndexedDB saves finish after the tap and an iPad can kill the app in between.
- M3: undo history limited to 100 steps, to keep each autosave small and fast.
- M3: project files use the `.cadabra` extension and the file picker accepts any file, because iPadOS disables files with extensions it doesn't know when a filter is set.
- M3: the app asks the browser to keep its data (`navigator.storage.persist()`) after the first save; it's local-only and reduces the risk of iPadOS clearing projects.
- M3: projects live in their own IndexedDB database, separate from the error log, so a fault in one cannot affect the other.

## Blocked

(nothing)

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

`src/App.tsx` home screen; `src/components/` UI; `src/state/settings.ts`; `src/log/` error log, breadcrumbs, export; `src/model/` feature tree, units, validation, samples; `src/engine/` kernel core, worker, client; `src/view/` Three.js view; `src/dev/` temporary `?dev` page; `tests/unit` (engine tests use `// @vitest-environment node`), `tests/e2e`.
