# Cadabra: project rules for Claude

Free, open-source (MIT) CAD app for kids. **Cadabra** = kid mode (ages 7-10). **Cadabra Teen** = teen mode.
Plan: `docs/SPEC.md`. Screen designs: `docs/mockups/`.

## Current milestone

**Milestones 1–7 (kid mode v1): complete** (tags `m2-done` … `m7-done`; merged to `main` locally, NOT pushed).
**Next: Milestone 8 (Teen mode: sketch and features)** on branch `milestone-8-teen-sketch`, built by an `opus` subagent.

**Owner's plan (given while away, Saturday night): After m8-done: Polish 1 (below), tag polish1-done, then STOP and wait for the owner. Do NOT start Milestone 9.** Finish M8 completely first (gate, merge, tag `m8-done`, update CLAUDE.md); don't rush or interrupt it.
Polish 1 = branch `polish-1`, same rules as every milestone (subagents with the model set explicitly, full gate, zoom into screenshots, merge and tag only when green, no pushing, stay inside `C:\CADabra`, two failed attempts → "Blocked"):

1. Rotation (`opus`, extra care), kid and teen: three −/+ rows (tip forward/back, tip left/right, spin), 15° steps, a "Lay it down" button for quick 90° turns. Rotation stored as plain numbers per shape; old files keep opening (migrate with a test if the format needs a version bump). Each step = one undo step, autosaved. Works with the hole rule, print check, flat-on-the-bed and STL/3MF export (a rotated shape's lowest point sits on the plate). Tests incl. print files of rotated shapes.
2. Lay on a face (`opus`): "Stick to a face": tap a face of another shape and the selected shape sits on it, turned to match (on a tube or cone, the curved side at the tapped spot). Tests + screenshot (e.g. a letter or box on the side of a tube). Also investigate bending letters around a tube: build it only if it reliably gives closed, printable meshes; otherwise don't, and write the findings under "Decisions made while owner was away".
3. Premade flat shapes (`sonnet`), in kid Draw and the teen sketch: triangle, square, rectangle, pentagon, hexagon, octagon. Tap one, it's placed at a default size, drag to size (quarter-inch snapping in kid mode); it becomes an ordinary closed outline that can be pulled up, edited and undone.
4. Sketch planes (`opus`, teen only): starting a sketch offers Front, Top and Right planes, plus "sketch on a face" for flat faces; add only what M8 didn't already do. Kid Draw stays on the floor.

When all four are done and the gate is green (lint, typecheck, unit, Playwright Chromium + WebKit repeated runs, build; screenshots zoomed in and compared): merge, tag `polish1-done`, update CLAUDE.md, write a short plain-English report of what works and what's left, then STOP.

**Owner's safety rules for Polish 1 (Cadabra runs smoothly and must not be broken):**

- Four separate branches, one at a time, lowest risk first: (3) premade flat shapes → `polish-1a`, tag `polish1a-done`; (1) rotation → `polish-1b`, `polish1b-done`; (4) sketch planes → `polish-1c`, `polish1c-done`; (2) lay on a face → `polish-1d`, `polish1d-done`. Each gated, merged and tagged on its own. If one fails twice: leave it unmerged, write it under "Blocked", carry on with the rest. `polish1-done` goes on `main` after the last one.
- Do not change, skip or loosen any existing test. All current tests must pass unchanged.
- Anything with no rotation comes out exactly as before: tests that a model saved without rotation builds with the same volume and the same STL/3MF as on `m8-done`. Rotation defaults to zero.
- Files saved by earlier versions must still open: keep sample project files from m3 to m8 as test fixtures and add a test that opens them.
- Kid screens stay as they are. New controls appear only when a shape is selected; nothing in the lessons changes.
- Re-measure speed and download size; stop and report if either gets noticeably worse.
- Every merge is tagged so a bad one can be undone. Never rewrite or delete existing tags or history.

**M8 progress (keep current; a fresh session picks up from here):**

- Plan: teen items live in `tree.teen` (ordered list: sketch, extrude, cut, revolve; `src/model/teenTypes.ts`) and `tree.rollback` (how many are built; missing = all). Kid shapes stay in `tree.features`. Combine: kid solids joined → teen features in order → kid holes cut everything (kid-only trees build exactly as before). Versions stay 1; an older app keeps unknown tree fields (readProject clones the tree), so it opens a teen file showing only kid shapes, never crashes.
- Sketch = points with ids + entities (line, arc a→b with r/ccw/big, circle) + `cons` (h/v; M11 adds more) + `dims` (len, r, dx, dy). Sizes are applied by a per-axis weighted union-find (`sketchSolve.ts`), not a general solver; missing sizes = free groups per axis + unsized radii. Face sketches store the captured plane (origin, normal, x dir), never a kernel face id.
- Done (committed): `teenTypes.ts`, `sketchGeom.ts`, `sketchSolve.ts`, `sketchEdit.ts`, `sketchProfile.ts` (closed shapes, nesting, axis side), `teenTree.ts` (rollback, insert, delete with dependents, names), `teenBasics.ts` (light structure check + repair, wired into `validate.ts`/`repair.ts`), `teenValidate.ts` (full check, engine), `engine/teenCore.ts` + `core.ts buildShape` (ordered build, `fallback` model when nothing good is shown yet, `lastGood.ts`), mesh `faces` + `model/meshFaces.ts` (flat face under a click), `units.parseLength`. Tests: `sketch.test.ts`, `teenModel.test.ts`, `teenEngine.test.ts` (real kernel), helpers `tests/helpers/teen.ts`.
- Done (committed, `3e38375`, not yet tested in a browser): teen workspace UI in `src/teen/` (`TeenWorkspace.tsx`, `SketchPanel`/`SketchOverlay`/`SketchInteraction` for sketch tools and typed sizes, `TreePanel` with the rollback bar, `FeaturePanel` for extrude/cut/revolve, `sizes.ts`, `editFlag.ts`, `TeenIcons`, `teen.css`), teen viewer theme (`Viewer.ts`, `ModelView.tsx`), App/Home wiring (Teen on Home opens the teen workspace), e2e spec `tests/e2e/teen.spec.ts` (written, never run).
- State when paused (owner asked to stop, coordinator stopped the subagent): working tree clean; `npm run lint` and `npm run typecheck` pass. NOT yet run on this code: `npm test`, `npm run build`, any Playwright run.
- To do next, in order:
  1. `npm test`, then `npm run build`.
  2. Run `tests/e2e/teen.spec.ts` in Chromium, then WebKit; fix what fails. The subagent was about to do this; check port 4173 is free first.
  3. Run the whole e2e suite: kid mode must be unchanged and every existing test must pass unchanged.
  4. Screenshots `m8-*` (brief list: sketch mode with dimensions and missing sizes, extrude + cut with tree, rollback part-way, failed-feature message, Home in teen mode), zoomed in and compared with `docs/mockups/Teen mode · Sketch and feature tree.png`.
  5. M8 row in Measurements (same method as M5–M7, plus a teen part's rebuild time).
  6. The "Teen mode: sketch and features (Milestone 8)" section under "Decisions so far", `M8:` decision lines, README.
  7. The gate: 5+ full e2e runs in a row, all green. Then the coordinator re-runs it, merges, and tags `m8-done`.
  8. Then the owner's Polish 1 plan above.
- How to resume: a fresh `opus` subagent with the original M8 brief, plus "continue from the M8 progress list in CLAUDE.md". The working method still applies: the coordinator doesn't write milestone code.
  Coordinator's gate re-runs: M4 — 139 unit, 5/5 e2e runs (68/68); M5 — 191 unit, 4/4 e2e runs (82/82); M6 — 307 unit, 5/5 e2e runs (110/110); M7 — 366 unit, 5/5 e2e runs (128/128); lint, typecheck, prettier, build green each time.

**Still for the owner (real-world checks Claude can't do):**

1. M5: print the finished pencil cup (and a word in letters) on the P1S from the saved STL/3MF.
2. M7 with the kids: the 8-year-old does lesson 1 · Pencil cup to "You did it!" (hardest: dragging the hole into the cup, then lifting it and making it tall). Watch where they hesitate, whether they use the picture or the sentence, and whether they find "Start this step over" and Skip.
3. Draw is locked until the cup lesson is done (tap it, read the note); then try Wall hook.
4. Leave a lesson half done, close the app, reopen: the Home card shows the progress.
5. Fit a cap with a real marker and a ruler: does "a little bigger than what you measured" land?
6. Grown-up: Settings > Make a teacher file, then open it with "Open"; also open `docs/teacher-files/name-tag.cadabra`.
7. Try everything on the iPad (only Chromium and WebKit on Windows were tested).

**Polish list (seen in review, not blocking):** the "You did it!"/step card can cover the top of tall models (the view isn't shifted for it); in the Wall hook lesson's drawing screen the card still says "Tap Draw"; a teacher-file build shows "Ready to print" mid-steps while lessons hide it; no "do this lesson again" for a finished lesson; build tiles on Home use a shape icon unrelated to the build (M4 note).
M6 review: the first hand-in passed every test but its screenshot showed letters with no top faces (overlapping outlines in the font → open meshes, also in STL/3MF). Sent back once; fixed in the font with tests that fail on the old font. Lesson: always zoom into screenshots, tests can miss what a kid sees.
The owner is away and asked Claude to work through the milestones alone, one branch per
milestone, merging to `main` and tagging `mN-done` only when unit + Playwright tests and the
build pass. **Do not push until the owner says so.** Rules for working alone: if something
still fails after two honest fix attempts, stop and write it under "Blocked"; record choices
under "Decisions made while owner was away"; stay inside `C:\CADabra` (no worktrees outside it).

**Working method from Milestone 4 on (owner's instruction, to save usage):** the main session only
coordinates and checks; subagents write the milestone code, with the model set explicitly:
M4, M5, M7, M12 → `sonnet`; M6 → `sonnet` (told to take extra care and test hard); M8, M10, M11 →
`opus`; M9 → `opus` writes a short plan, then `sonnet` implements; fixing a blocked or repeatedly
failing test → `opus`. The coordinator gives a full brief (SPEC goals, mockups, CLAUDE.md, all
rules), then re-runs the whole gate itself (lint, typecheck, unit, Playwright Chromium + WebKit,
build) and compares screenshots with the mockups before merging and tagging. A failed gate goes
back to the same kind of subagent once more; after two failed attempts → "Blocked". If a
subagent's model can't be set, stop and write that under "Blocked" (never do the work in the
main session instead).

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
- Screens use `launch.ts`: `reopenLastBuild()` at startup, `openBuild()`, `startNewBuild()`, `startImportedBuild()`, `closeBuild()`; call `noteSettled()` once the build has shown (the `?dev` page does it when the engine has a result).
- Project files: `.cadabra` (JSON with `app: 'Cadabra'`, `format: 1`, history included, device id left out). Opening a file always makes a new build. Max 10 MB. File picker has no `accept` filter (iPad greys out unknown extensions); bad files get a child-safe message.

### Kid workspace (Milestone 4)

- **Screens:** `src/App.tsx` decides: splash → `reopenLastBuild()` → Home (`src/home/Home.tsx`) or Workspace. The workspace (`src/workspace/Workspace.tsx`) is a lazy chunk with the engine and 3D view; Home never loads Three.js or the engine (an e2e test checks).
- **Home:** Build! card (new build), Open card (file via `readProjectFile` + `startImportedBuild`; bad file → friendly message), "My builds" tiles (`listProjects()`, "Today"/"Yesterday"/"N days ago" in `home/dates.ts`), dashed "+ New". The Lessons row is Milestone 7: shown as one honest "Lessons are coming soon!" card.
- **Workspace layout:** home button + build name (editable) + Undo/Redo + Print (shown, disabled: Milestone 5); left tray Box/Tube/Ball/Cone (Letters and Draw shown locked: Milestone 6); center 3D view with zoom +/−, reset view, and shape "chips" (tap a chip to select a shape: the reliable way to reach a hole hidden inside a solid); right properties panel (name, Solid/Hole, +/− rows, colors, Copy, Remove). A small "Not saved yet… trying again" note shows only if saving fails.
- **Tree actions** are pure functions in `src/workspace/actions.ts` (add at a free floor spot, copy, remove, mode, color, move). Size rows, steps, snapping and limits are in `src/model/geometry.ts` (quarter inch, or 1 mm in mm mode; min ¼ in, max about 78 in; "Up" lifts a shape off the floor, holes may go below the floor).
- **Which shape was tapped?** The engine returns one mesh, so `src/view/proxies.ts` builds a plain Three.js stand-in shape for every feature (from its own size/position). They are raycast for picking (invisible), drawn as the blue selection outline, and drawn as translucent dashed "ghosts" for holes (holes have no surface in the engine mesh). Tapping the already-selected shape picks the shape behind it (`chooseTap` in `view/Interaction.ts`). Tapping empty space deselects.
- **Per-shape colors:** features have an optional `color` = id from `model/colors.ts` (green, blue, orange, yellow, purple, pink); ids, never free text. The combined mesh is colored per point: each vertex gets the color of the last solid that reaches it (`view/colorize.ts`, `geometry.solidAt`). Old projects without colors open green; unknown colors/non-text names are repaired on read (`model/repair.ts`, called from `readProject`). `TREE_VERSION` and `PROJECT_FORMAT` stay 1.
- **Touch handles** (`workspace/Handles.tsx`, plain buttons over the view, 48 px targets): dot on top = height, dot on the side = width, small dot at the bottom = lift. **Dragging the selected shape itself slides it on the floor** (`view/Interaction.ts`; a selected hole is grabbed even when it is hidden inside a solid). Every value snaps to the grid. One drag = one undo step (a per-drag `mergeKey`). Turning the view is switched off while a drag is taking place (the Viewer's `pointerDownHook` runs before OrbitControls). Drag maths (rays, planes, closest point on a line) is in `view/dragMath.ts`.
- New shapes (1 in) land on the nearest free floor spot and are selected; if off screen, the view refits (`Viewer.ensureVisible`). Reset view fits the model AND all shapes (holes included).
- Keyboard: Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z or Ctrl+Y redo, Delete/Backspace removes the selected shape (never while typing in a box).
- About section in Settings: Cadabra MIT, OpenCascade LGPL 2.1 notice with source links (OCCT and replicad), replicad/Three.js/Preact MIT, Fredoka OFL, version.
- Teen mode still shows this same kid workspace (the teen workspace is Milestone 8).
- Test hook: `window.__cadabraWs` (engine snapshot, tree, selected id, shape/point screen positions, pick) for Playwright. The `?dev` page is unchanged and its tests still pass.

### Printing (Milestone 5)

- **Where:** `src/print/` is pure (no kernel, no screen): `zip.ts` (CRC-32 + store-only zip writer), `mesh.ts` (drop on bed, weld, face outwards), `formats.ts` (binary STL, 3MF, file names), `presets.ts`, `rules.ts` (the printability rules). Kernel side: `src/engine/printCore.ts` (`analyzeTree`, `exportTree`, `findThinWalls`); `core.ts` now exposes `buildShape()` (the joined-and-cut shape) and `buildTree` uses it. UI: `src/workspace/PrintSheet.tsx`, the badge and Print button in `Workspace.tsx`, a Printer section in Settings.
- **Worker + client:** two new messages, `check` (measure for the check; returns the analysis and a coarse placed mesh for the preview) and `export` (returns the file bytes). `EngineClient.check()` / `exportFile()` return promises; jobs wait for the engine, run after any build, time out after 60 s, and **a crash or hang during a job only rejects that job and restarts the worker** (the model on screen stays; no "Something went wrong"). Kernel failures in a job are logged (kind `engine`).
- **Flat on the bed:** `placeOnBed`: lowest point z = 0, bounding-box middle at the middle of the plate (x = bed.x/2, y = bed.y/2), whatever the kid lifted or sank. STL and 3MF both carry plate coordinates (no 3MF build transform), so a slicer that keeps file positions shows the model in the middle of the plate; slicers that re-center STLs do that themselves.
- **Files:** STL = binary, 80-byte header (not starting with "solid"), mm. 3MF = zip (stored, no compression) with `[Content_Types].xml`, `_rels/.rels`, `3D/3dmodel.model` (`unit="millimeter"`, one object, one build item, title metadata). The mesh is **welded** (one point per corner) and every triangle faces outwards, so every edge is shared by exactly two triangles (tests check). Export mesh tolerance 0.02 mm / 0.1 rad (screen uses 0.05 / 0.2). File name = build name (letters, numbers, space, _ and - only, else "build"). Saved with the same download helper as project files (`downloadBlob` in `project/fileIO.ts`, works on iPad). Works offline (e2e test).
- **Printer presets** (`presets.ts`; add one line to extend): Bambu P1S 256³ (default), X1 Carbon 256³, A1 256³, A1 mini 180³. Chosen in Settings > Printer, stored in settings (`printer` id; unknown or missing = P1S). The name shows in the Ready badge and on the print screen.
- **Printability check** = the engine measures (`PrintAnalysis`), `checkPrintable(analysis, printer)` makes the issues. Thresholds, all in `rules.ts`:
  - **Too big:** any of x/y/z of the real model is more than the build volume (+0.01 mm). Points at the longest solid shape.
  - **Floating:** the fused model is split into its separate solids (OpenCascade); a piece whose lowest point is more than 0.05 mm above the model's lowest point would not touch the plate once dropped flat. Points at the solid shape that makes up most of that piece. Lifting the whole model is fine (it drops). Several separate pieces that all touch the plate give a gentler "separate pieces" warning. A ball touching a tube at a single point counts as floating (the kernel keeps them as two pieces).
  - **Thin wall:** minimum wall 1 mm (two lines of a 0.4 mm nozzle plus a little); flagged below 0.95 mm because the mesh is only accurate to ~0.05 mm. Approximate: from up to 300 points spread over the surface, a ray goes straight into the material; if the first face it hits looks straight back (normals within ~14° of opposite) closer than the limit, that is a thin wall. Pointed cones, spheres and slopes never trigger it (their opposite faces are not parallel). A spot needs 2 or more hits, to ignore noise. Points at the solid containing the spot. The pencil cup (¼ in walls) and plain box/tube/ball/cone builds pass cleanly (tests). Known limit: a thin wall smaller than the sample spacing can be missed.
  - **Empty:** "Nothing to print yet"; the save buttons are disabled.
  - **Warnings never block saving** ("A grown-up can still print it."); the "Show me" eye button selects the shape involved and closes the sheet.
- **Workspace:** the Print button opens the print sheet (plate preview from above, check results, Save STL / Save 3MF). The bottom-left badge is the mockup's "Ready to print · Fits Bambu P1S · flat on the bed", or an orange "Check before printing" with the first problem; tap it to open the print sheet. The check runs 0.5 s after the last change. No badge while checking or when the build is empty.
- Test helpers that read STL/3MF back: `tests/helpers/printFiles.ts`.
- **Not verified (needs the owner):** a real print on the P1S, and how Bambu Studio places and reads the files (it should read the 3MF as mm and keep the position; an STL gets centered by the slicer). My own readers in the tests only prove the files are well-formed and watertight.

### Letters and drawing (Milestone 6)

- **Two new feature kinds** (`TREE_VERSION` and `PROJECT_FORMAT` stay 1; old projects open unchanged): `text` = `{ text, size, thickness }` and `outline` = `{ shape, height }`, plus the shared base fields (position, mode, color...). All in mm, Z up.
  - **text:** `size` = capital letter height (default 1 in), `thickness` = how far the letters stand up (default ¼ in). `position` = middle of the word's width and middle of the capital height; z = bottom. Built by replicad `textBlueprints` + `sketchOnPlane('XY').extrude(thickness)` with Fredoka Bold.
  - **outline:** `shape` is `{ type: 'circle', radius }` or `{ type: 'path', start: [x,y], segs }`; each seg is `{ t: 'line', to }` or `{ t: 'curve', to, via }`. Points are local to `position`; the last seg ends on `start` (closed). **A curve is a circular arc through three points: its start, `via` and its end** (`via` is the draggable middle dot; a flat curve becomes a line). Built with replicad `draw().lineTo/threePointsArcTo`, `drawCircle` for circles.
  - **draft:** `tree.draft?: { start, segs }` = the open drawing in progress. The engine ignores it. It is saved, journaled and part of every undo step (each dot = one undo step; one drag = one step). Closing removes the draft and adds the outline feature in the same step, so Undo reopens the drawing.
- **Files:** `src/model/text.ts` (cleaning, widths, ink box, limits), `fontMetrics.ts` (generated table: advance + ink top/bottom per character; no font parser outside the worker), `outline.ts` (arcs, flattening, area, crossing test, `checkOutline`, tidy), `outlineBasics.ts` (tiny shared bits: limits, messages), `validateContent.ts` (full checks, engine only), `src/engine/font.ts` (loads the TTF into replicad), `src/workspace/DrawMode.tsx` + `drawActions.ts` + `drawingFlag.ts` (drawing screen), `src/assets/fonts/Fredoka-Bold.ttf` + `OFL.txt`.
- **Validation is split to keep the home screen small:** `validate.ts` (light: structure only, used everywhere) and `validateContent.ts` (`validateTreeFull`, used by `buildTree`: text content, letter sizes, outline geometry). Error codes: `bad-text`, `outline-open | crossing | tiny | thin | many | bad`; messages are child-safe, details go to the log.
- **Limits:** letters: 14 characters, capital height 3–600 mm. Outlines: at most 60 sides, bounding box at least 2 mm per side, area at least 4 mm², narrowest width at least 0.5 mm (2·area/perimeter), up to 2000 mm, all numbers finite, no side crossing another (arcs are checked as 10° polylines; touching or folding back counts as crossing). Zero-length sides are removed and flat curves become lines automatically; orientation is normalised.
- **The font file has its overlaps removed.** `Fredoka-Bold.ttf` = the woff2 converted to TTF, then run through fontTools `removeOverlaps` (needs the pip package `skia-pathops`; build-time only, not a project dependency; recipe: `from fontTools.ttLib import TTFont; from fontTools.ttLib.removeOverlaps import removeOverlaps; f=TTFont(src); removeOverlaps(f); f.save(dst)`). Why: Fredoka draws many glyphs (a, m, n, r, u, y, f, t, 1 2 6 9 ? @ and most accented ones) as overlapping contours. The kernel still reported the right volume for those, but its cap faces (top and bottom) were never meshed: **the 3D view showed letters with no tops and the STL/3MF files had holes** (found by the coordinator in `m6-workspace-letters.png`). With the overlaps removed all 187 characters mesh closed. Widths and heights are unchanged (same advances). OFL: no Reserved Font Name is declared in the license header, and the file keeps the same name. Tests that catch it: `tests/unit/lettersMesh.test.ts` (closed mesh, same volume as the kernel, every character, STL too) and the e2e test "looking straight down, every letter is filled in" (`Viewer.topDownPixels`, test hook `__cadabraWs.topDownPixels`). Both fail with the old font file.
- **The "8"** meshes with four edges meeting where its two round halves touch (edge check is relaxed for it in the test; volume still has to match). The STL check uses a 0.0001 mm weld grid (a coarser grid gives false "edge used 3+ times" from nearly-touching vertices).
- **Letters text rules:** `cleanText` keeps NFC-normalised supported characters (Latin letters with accents, digits, common punctuation; 187 characters), collapses whitespace, trims and cuts at 14. Emoji and other scripts are dropped with a friendly note. Empty or spaces-only text is never committed (the old word stays). `+ Ç ç ø` are NOT supported on purpose: even with overlaps removed the kernel fails ("no volume") on them; a pair test over 4,900 letter pairs found no other problem.
- **Font loading:** the worker fetches the TTF (`?url` import, `cache: 'no-store'`, same reason as the .wasm) only when a build contains text; retried on the next build if it fails. Workbox precaches it (`ttf` in the glob). The home screen and 3D view never load it.
- **Memory:** text builds look like a leak (~2 MB per build) if builds run back-to-back in one synchronous loop: replicad frees shapes through FinalizationRegistry, which needs the event loop to turn. The worker handles one message at a time, so real use is flat (checked: 0.0 MB growth with a yield between builds). Memory tests must `await` between builds.
- **Drawing screen** (`DrawMode.tsx`, opened by the Draw tile; unlocked now): left card "1 Draw on the floor" = an SVG with a dot grid (every ½ in / 10 mm), quarter-inch (1 mm) snapping, faint footprints of existing shapes; right card "2 Pull it up" = a second 3D view with one top handle (thickness), −/+, Done. Tools: Line, Curve (taps the end, then drag the little middle dot), Circle (center, then radius), Erase (a dot). Tapping the first dot closes the shape. A side that would cross another is refused at tap time with a note; the draft is unchanged. A circle is refused while a path is in progress. Dots can be dragged. Closed shapes are edited only with Undo or by Remove in the workspace; the height has +/− and the handle.
- **Surviving a crash/reload mid-drawing:** the draft is in the tree (journal + IndexedDB like everything), and `cadabra.drawing.v1` in localStorage ({projectId, createdId}) brings the drawing screen back after a reload. Back keeps the draft (the Draw tile shows a yellow dot).
- **Picking:** text uses a box around the word's ink (`textInkBox`; includes letters that go below or above the capitals); outlines use an exact extruded stand-in. Per-shape colors: `solidAt` ignores an up-facing surface at a shape's bottom plane and a down-facing one at its top plane, so letters standing on a box don't smear colors.
- **Handles:** text — top = thickness, side = scales the letters (+/− rows: Tall, Thick, Up); outline — top = thickness only (no side handle; +/− Thick, Up).
- **Printing:** letters and drawn shapes go through the same check and STL/3MF export. A word is made of several separate pieces by design, so the "separate pieces" warning treats all letters of one word as one piece (`PieceFact.letters`); a floating word is still flagged. Letters' thin-wall check is arithmetic, not the ray test (rounded corners fooled it): a stroke is 21% of the letter height (`LETTER_STROKE_RATIO`), capped by the thickness; below 0.95 mm it warns ("A wall is very thin").
- **Test hooks:** `window.__cadabraWs` works in drawing mode too (`viewer` is null there). `tests/helpers/engineSetup.ts` starts the kernel and installs the font in Node tests (font as a `?inline` data URL).

### Lessons and teacher files (Milestone 7)

- **Where:** `src/lessons/` — `types.ts` (Step, Lesson, Guide, Teacher), `checkTypes.ts` (the `Check` type, `cleanCheck`, no geometry), `checks.ts` (`checkPasses`, uses geometry), `lessonList.ts` (what the Home screen needs: id, title, picture, tint, `stepCount`), `lessons.ts` (the five lessons' steps; loads with the workspace), `guideData.ts` (starting/reading a guide, teacher instructions, `fillUnits`; light, used by Home/project code), `guide.ts` (`advanceGuide`, `confirmStep`, `skipStep`, `startOverTree`, `stepsOf`), `progress.ts`, `drawUnlock.ts`, `drawScan.ts`, `StepCard.tsx`, `StepIcon.tsx`, `LessonPicture.tsx`. UI: `components/TeacherMaker.tsx` (lazy chunk), Home lessons row in `home/Home.tsx`, Draw lock in `workspace/Tray.tsx`.
- **Lesson data** is plain typed objects: `{ id, title, picture, tint, steps: [{ title?, text, icon?, check }] }`. `text` may hold `{1.5 in}`: shown in the child's unit ("1 ½ in" / "38.1 mm"). Five lessons, 6–7 steps each: pencil-cup (7), wall-hook (6, uses Draw), game-die (7), spinner (7), fit-a-cap (7, starts with a measuring step). The `stepCount` in `lessonList.ts` must equal the real number of steps (a unit test checks).
- **Check types (only five):** `confirm` (child taps "I did it"), `measure` (child sets a measurement with −/+, saved as `guide.measuredMm`), `has` (a shape matches: `kind`, `mode`, `count`, `minWidth/maxWidth`, `minHeight/maxHeight`, `minSpan`, `cube`, `overMeasured:{min,max}` = width over the measurement), `holeIn` (a hole sits in a solid: `fit:'center'|'whole'`, `through`, `opensTop`, `leaveFloor`, `dent`, `maxHoleWidth`, `holeKind`, `solidKind`, `count`), `joined` (all solids overlap by ≥ 1 mm so it prints as one piece; kissing along a line does not count). All lengths mm. **Forgiving:** sizes may be 1 mm short (`TOL_MM`, so mm mode, which snaps to 1 mm, can reach "3 in"), order and extra shapes don't matter, a step whose check already holds is passed straight away (chains through several steps), and progress never goes backwards (undoing a finished step does not un-finish it).
- **Guide = progress inside the build.** `Project.guide?: { kind:'lesson'|'teacher', lessonId?, title?, steps?, step, done, stepStart: FeatureTree|null, measuredMm? }`, saved/journaled/read back like the rest (`readProject` → `readGuide`: unknown lesson/shape = dropped, numbers repaired). `ProjectEditor.setGuide()` saves it (bumps `rev`, not an undo step). The workspace calls `advanceGuide` after every change; "Nice!" shows for 1.8 s (no sound). `stepStart` = the tree when the step began; **"Start this step over" = `editor.change(stepStart)`, one undo step** (button in the top bar, also in the drawing screen's header; disabled when the build equals the step start; hidden when done). A small "Skip ›" in the card moves on (never from the last step, which must be earned). Done card: "You did it!" + Print button (opens the print sheet).
- **Lesson progress index on the device:** `cadabra.lessons.v1` (localStorage, written synchronously) = `{ v:1, lessons:{ [id]:{ projectId, step, done } } }`, read defensively (`progress.ts`); only the Home screen's cards read it. A lesson opens as a new build named after it (`startLesson` in `project/launch.ts`); opening it again continues that build; if the build is gone the lesson starts over. Lesson builds also appear in "My builds".
- **Draw unlock rule (carries out the M6 note "lesson-gated unlocking is left to M7"):** Draw is open if (a) the grown-up switch in Settings is on (`settings.drawUnlocked`, for good), or (b) the Pencil cup lesson is done, or (c) the child already has a drawn shape (`cadabra.drawused.v1` = '1'; set whenever a tree has an outline, and once at first launch by `scanForDrawnShapes()` over the builds already on the device, so nobody who used Draw in M6 loses it), or (d) the open build is the Wall hook lesson. Locked tile: dimmed with a lock badge; tapping it says "Finish the Pencil cup lesson to unlock Draw." (never a dead end, with OK). The Tray button keeps `data-testid="open-draw"`, `aria-label="Draw, locked"` while locked.
- **Teacher files:** same `.cadabra` JSON plus an optional field `"teacher": { "title", "steps": [{ "title"?, "text", "icon"?, "check"? }] }`. `PROJECT_FORMAT` stays 1: `readProject` builds the project from the fields it knows, so an older app opens the file and ignores `teacher` (a unit test checks the same file reads fine without the field). `projectFromFile` reads it with `readTeacher`: text only (control characters removed, one line, title ≤ 40, step text ≤ 140, step title ≤ 40, ≤ 12 steps, icon must be a known id, `check` goes through `cleanCheck`; unreadable check = "I did it" step). Rendering is always as text nodes (Preact), never HTML. Unusable instructions are dropped and the build opens with a notice: "The steps in this file couldn't be read, so you get the build without them." (or "Some of the steps … were left out."), shown as a dismissible note in the workspace (`ReadResult.notice`). A file never brings its own progress (a `guide` field in a file is ignored); a teacher file always starts at step 1 with `stepStart` = the file's tree. A build with teacher instructions saves them back into `.cadabra` when exported.
- **Making one:** Settings > Grown-up > "Make a teacher file" (`TeacherMaker.tsx`): title, up to 12 one-sentence steps (plain "I did it" steps), "Start from" = an empty floor or any build in My builds; "Save the file" downloads `<title>.cadabra`. Checks are written by hand in the JSON (documented). `docs/teacher-files/README.md` is written for teachers; `docs/teacher-files/name-tag.cadabra` is an example (three self-checking steps and a last "I did it").
- **Sandbox:** the Home "Build!" card says "Free building: an empty floor"; a build without `guide` has no step card.
- **Test hooks / helpers:** `tests/helpers/lessonKid.ts` plays each lesson to the end with the screens' own actions (`FINISH[i](unit)`, in and mm); `tests/helpers/lessonUi.ts` = shared Playwright clicking helpers; `unlockDraw(page)` in `tests/e2e/fixtures.ts` writes the same `drawUnlocked` setting as the switch (existing M6 e2e specs call it before `goto`).
- **While a lesson is not finished the Print badge ("Ready to print" / "Check before printing") is hidden** (mid-lesson "separate pieces" would only confuse); the finished models of all five lessons are proven to build and pass the print check in `tests/unit/lessonsPrint.test.ts`.
- **CSS names:** `.step-btn` already belongs to the properties panel's −/+ buttons; the lesson card uses `.guide-btn` (a first version clashed and squeezed the buttons to 52 px, found in a screenshot).

## Decisions made while owner was away

- M3: crash journal in localStorage on top of IndexedDB, because IndexedDB saves finish after the tap and an iPad can kill the app in between.
- M3: undo history limited to 100 steps, to keep each autosave small and fast.
- M3: project files use the `.cadabra` extension and the file picker accepts any file, because iPadOS disables files with extensions it doesn't know when a filter is set.
- M3: the app asks the browser to keep its data (`navigator.storage.persist()`) after the first save; it's local-only and reduces the risk of iPadOS clearing projects.
- M3: projects live in their own IndexedDB database, separate from the error log, so a fault in one cannot affect the other.
- M3: the Playwright test "engine download fails" now runs with service workers blocked. It failed 2 times in about 30 full runs: under load the service worker had already saved the engine and answered the download, so the blocked download the test needs never happened (the real app can't get stuck this way). It now also checks that the download really failed. Verified 20/20 alone and in repeated full runs.

- M4: picking uses simple per-shape proxy geometry in Three.js (no engine changes, no new dependency); cheapest reliable way to know which shape was tapped.
- M4: per-shape colors are done by coloring the mesh's points by which solid contains them, rather than building one engine mesh per shape (that would be slower and break the "one joined model" rule).
- M4: colors are stored as short palette ids, so a damaged or hand-edited file can never inject anything odd; unknown ids repair to the default instead of rejecting the file.
- M4: Print, Letters and Draw appear in the layout but are disabled/locked (Milestones 5 and 6), and Lessons is a "coming soon" card, so the screens match the mockups' layout without pretending to work.
- M4: shape chips (a row of the build's shapes) were added to the view, not in the mockup: a hole inside a solid can't always be tapped in 3D, and kids must never get stuck.
- M4: a selected hole can be dragged even when it is hidden behind a solid, because that is where holes normally are.
- M4: the random e2e failures (a WebKit test stuck for 2 minutes, then failing; about 1 full run in 10) are a bug in Playwright's WebKit for Windows, not in Cadabra: now and then a page with the 3D view stops getting animation frames while everything else on it keeps working, and Playwright can't click without them. Traced with in-browser probes; it happened in different tests (Try again, Save as file, dragging, pencil cup). Fixed in the tests only: `tests/e2e/fixtures.ts` gives every WebKit page a tiny watchdog that repaints a 1px dot when a frame is over a second late, which restarts frames, and prints a `[webkit] animation frames stalled` line when it had to. All e2e specs import `test`/`expect` from `./fixtures`. No test was skipped or loosened. This corrects the M3 note above: the service-worker explanation for the "engine download fails" failures was a guess that was never proven (the M3 failures were in Chromium and could not be reproduced in about 70 full runs here; service workers stay blocked in that test because it is a fair "first visit" either way).
- M4: the offline smoke test checked the Fredoka font a moment too early (it loads just after the text appears; seen failing once in Chromium); it now waits for the font to finish loading, then checks it came from the cache.
- M4: the home screen JS doubled (23 kB → 47 kB raw) because the saving layer (database, journal, files) and the home/app code are now part of it; it still has no Three.js or engine. Accepted: gzip is only 18 kB.
- M5: no zip library; a ~100-line store-only zip writer (3MF needs no compression, models are small), tested against known CRC-32 values and read back by an independent reader.
- M5: the check runs in the worker as its own job instead of inside every build, so normal editing is not slowed; it runs 0.5 s after the last change.
- M5: warnings never block saving (a grown-up can still print); only an empty build cannot be saved.
- M5: STL and 3MF are written at plate coordinates (centered at bed/2), no 3MF build transform, so any slicer that keeps file positions shows the model in the middle of the plate.
- M5: the thin-wall check is a ray test on the mesh (approximate, parallel faces only) rather than exact geometry, to avoid false alarms on cones and spheres; minimum wall 1 mm.
- M5: three extra printers (X1 Carbon, A1, A1 mini) were added next to the P1S because their build volumes are well known; easy to remove or extend.
- M5: the print preview is a flat top-down drawing (canvas) on the plate, not a second 3D view, to avoid a second WebGL context and extra weight.
- M5: a ball touching a tube at one point is reported as floating, because the kernel treats it as two separate pieces.

- M6: Draw is unlocked now (not after lessons); lesson-based unlocking is left to Milestone 7.
- M6: outlines are lines and three-point arcs (or a circle) stored as plain numbers; the open drawing lives in `tree.draft`, so every dot is an undo step and is autosaved/journaled; versions stay 1 (new kinds only add, nothing existing changed).
- M6: the Fredoka Bold TTF (converted from the existing woff2 with fonttools and with the glyph overlaps removed, OFL license beside it) lives in `src/assets/fonts/` and is downloaded lazily by the worker and precached; adds 36 KB. Overlaps are removed because otherwise many letters have no top or bottom face in the mesh.
- M6: word widths come from a generated table (`fontMetrics.ts`), not a font parser, so the home screen and 3D view stay light; kerning (a few %) is left out of the proxy box only.
- M6: letters are limited to 14 characters; unsupported characters are dropped with a note; `+ Ç ç ø` are unsupported because their glyph outlines overlap and the kernel cannot build them.
- M6: validation is split (`validate.ts` light, `validateContent.ts` full, engine only) because merging the geometry checks into the home screen bundle raised its size by 19%.
- M6: a crossing side is refused at tap time with a note ("That line would cross another one. Try a different spot."; nothing was added, so it doesn't say Undo) rather than accepted and rejected later, so a kid can never finish a shape that cannot be built; same for a circle while a path is in progress.
- M6: `cadabra.drawing.v1` in localStorage restores the drawing screen after a reload; Back keeps the draft rather than discarding it.
- M6: `solidAt` ignores flat faces at another shape's bottom/top plane, to stop color smearing where letters touch a box.
- M6: the letters' printability check uses arithmetic (stroke = 21% of height) rather than the ray test, and a word's letters count as one piece, because the ray test flagged rounded corners and a word is meant to be several pieces.
- M6: placed dots can be dragged and erased, but a closed shape is not editable beyond height/move/copy/remove/undo; keeps the screen simple.

## Measurements per milestone

First download = everything the service worker precaches (gzip). Engine numbers from the `?dev` page (Chrome, this PC) and Node.

| Milestone | First download | Home screen JS       | Build-screen JS                         | Engine start                                              | Pencil cup build                  | Kernel memory                                        |
| --------- | -------------- | -------------------- | --------------------------------------- | --------------------------------------------------------- | --------------------------------- | ---------------------------------------------------- |
| M2        | 7.3 MB         | 23.0 kB (9.4 kB gz)  | 570.5 kB (141.9 kB gz)                  | ~0.8 s                                                    | ~140 ms cold, 15–26 ms warm       | 100 MB, flat                                         |
| M3        | 7.28 MB        | 23.0 kB (9.4 kB gz)  | 583.7 kB (146.4 kB gz)                  | 0.79 s                                                    | 128–197 ms cold, 14–24 ms warm    | 100 MB, flat                                         |
| M4        | 7.24 MB        | 46.9 kB (18.0 kB gz) | 580 kB + 14 kB (144.7 + 5.1 kB gz)      | 0.69 s                                                    | 11 ms warm (cold not re-measured) | 100 MB, flat                                         |
| M5        | 7.27 MB        | 48.0 kB (18.4 kB gz) | 581.5 kB + 20.7 kB (145.3 + 7.5 kB gz)  | 0.65 s                                                    | 92 ms cold                        | 100 MB, flat (also after 4 exports)                  |
| M6        | 7.31 MB        | 50.8 kB (19.4 kB gz) | 619.6 kB + 34.2 kB (158.1 + 12.0 kB gz) | 0.65 s (browser, not re-measured; Node 0.21 s incl. font) | 206 ms cold, 24 ms warm           | 104.9 MB, flat (100 builds with letters + a drawing) |
| M7        | 7.32 MiB       | 61.4 kB (23.0 kB gz) | 620.4 kB + 50.4 kB (158.0 + 16.8 kB gz) | 0.77–0.83 s page to ready (worker 0.67–0.72 s)            | 95–102 ms cold (browser)          | 100.0 MB, flat                                       |

Coordinator's like-for-like browser check (Chromium, `?dev` page, fresh context, 5 samples, script in the session scratchpad): engine start M5 0.67–0.76 s vs M6 0.65–0.76 s; pencil cup cold build M5 122–139 ms vs M6 122–145 ms. No change; the M6 row's 206 ms is a Node figure.
Units: the "First download" figures for M4 and M5 are MiB (gzip); M2–M3 were probably measured the same way but that isn't recorded, so compare later milestones against M5 using the same method.
M5 notes: first download is in MiB (M4: 7.24); measured the same way, M4's build is 7.62 MB decimal and M5's is 7.62 MB. Export of the pencil cup, from the click to the browser's download event (Chromium on this PC, engine running): STL 51–73 ms, 3MF 51–82 ms.

M6 notes: first download in MiB (gzip, from `dist/sw.js`'s precache list: 26 files, 24.2 MB raw / 7.67 MB gzip decimal; M5 was 7.27 MiB, so +0.6%). Home screen JS +5.7% (the home screen still loads no Three.js, engine or font parser; an e2e test checks). Added font: Fredoka-Bold.ttf 36.2 kB (about 20 kB gzip) in the precache; the old woff2 (15.9 kB) is still there for the interface. Build times in Node with the real kernel: **5-letter word ("Hello", 1 in) 340 ms cold, ~175 ms warm; drawn shape (rectangle with one curved side) 9 ms cold, 4 ms warm**; pencil cup 206 ms cold on this run (M5: 92 ms; Node timing varies by run), 24 ms warm. Kernel memory: 100 builds of a word + a drawing, with the event loop turning between them: 104.9 MB before and after (back-to-back synchronous text builds grow ~2 MB each until the loop turns; see the Memory note above).

M7 notes: first download = 27 precached files, 23.12 MiB raw / **7.32 MiB gzip** by the same method as M6 (7.31 MiB), +0.1%. Home screen JS 50.8 → 61.4 kB (+21%; gzip 19.4 → 23.0 kB, +18%): the lesson cards, lesson list (no step texts), light data helpers, the guide/teacher readers (needed by the saving code) and the picture SVGs; the home screen still loads no Three.js, engine or font parser (the e2e test checks). Lazy: `Workspace` chunk +16 kB raw (step texts, checks, step card, geometry for checks), `TeacherMaker` 1.75 kB. A first version put everything in the home chunk (67.9 kB, +34%); splitting it brought it to the above. Browser measurements on `?dev` (Chromium, fresh context each, 5 samples, a temporary spec): page load to engine ready 766–825 ms (worker's own init 672–716 ms); pencil cup cold build, click to model, 95–102 ms (worker 96–101 ms); kernel memory 100.0 MB. Same method as the coordinator's M5/M6 check (M5 122–139 ms, M6 122–145 ms cold; this PC's numbers move a little run to run, so there is no sign of a change). Finished lesson models (all five) build and pass the print check in Node (`lessonsPrint.test.ts`).

M3 extra: a pencil cup with a full 100-step undo history is a 31 KB journal, 0.14 ms to write out.

## Screenshots

`npm run screens` (Playwright project `screens`, iPad landscape 1194×834) writes `docs/screenshots/`. It is excluded from `npm run test:e2e`, so normal runs never rewrite images. M3: `m3-home.png`, `m3-dev-saving.png` (no mockup for these temporary screens; `m3-home.png` is the old placeholder home, don't regenerate it).
M4: `m4-home.png`, `m4-workspace-hole-selected.png`, `m4-workspace-nothing-selected.png`, `m4-settings-about.png` (1194×834). Differences from the mockups:

- Home: no real Lessons row (one "coming soon" card); build tiles use a simple colored shape icon, not a picture of the model; fonts/colors/cards match; the "Open" subtitle wraps onto two lines.
- Workspace: no "Make it a hole" step card (lessons, M7) and no "Ready to print" badge (M5); Print is shown but disabled; Letters and Draw are shown locked (the mockup's Draw is dark and active); extra shape chips at the bottom-left; the mockup's side dot sits on the rim, ours is mid-height on the side and there is a third small dot at the bottom for lifting; the 6th/5th swatches (purple, pink) are extra; the hole is a blue translucent dashed ghost, not a dark inner floor; Undo shows greyed out when there is nothing to undo; zoom +/−/reset match; the floor grid is flat and square, not as faint as the mockup.
- Coordinator's extra notes: the "Robot box" tile shows a ball icon (the tile icon comes from one of the build's shapes, not its name); the hole's light ghost reads less clearly than the mockup's dark inner floor (revisit when polishing).
- Settings/About: no mockup.
  M5: `m5-workspace-ready.png` (pencil cup with the Ready badge), `m5-workspace-warning.png` (floating ball: orange badge), `m5-print-good.png`, `m5-print-warning.png`, `m5-settings-printer.png` (1194×834). Differences from the mockup and earlier screens:

- The "Ready to print · Fits Bambu P1S · flat on the bed" badge is bottom-left like the mockup (green card, check icon); the shape chips move up above it while a badge is shown. The warning version is orange and shows the first problem.
- The Print button is the mockup's blue Print button, now enabled. There is no mockup for the print sheet, the Printer section in Settings or the warnings; they reuse the existing cards, colors, Fredoka headings and 48+ px buttons.
- Print sheet: a flat top-down drawing of the plate (not 3D); the pencil cup shows as a ring with a darker floor.
- Still as before: no "Make it a hole" step card (M7), Letters and Draw are now unlocked (M6).

M6 (`npm run screens`, 1194×834): `m6-draw-mid-drawing.png` (three sides and a curve drawn, shape not yet closed), `m6-draw-pulled-up.png` (closed, pulled up, ¾ in thick), `m6-workspace-drawn-shape.png` (the drawn shape in the workspace), `m6-workspace-letters.png` ("Cadabra" in pink, Ready to print), `m6-draw-crossing-message.png` (the friendly crossing-lines note). Differences from the "Draw and pull up" mockup:

- The mockup is a dark header with step circles; ours uses the app's light page with blue step circles "1 Draw on the floor" / "2 Pull it up", the same Fredoka headings, rounded white cards, a dark size badge ("2 in") on the drawing board and "¾ in thick" on the 3D view, and the green "Shape closed! Now pull it up." note.
- Tools are Line, Curve, Circle, Erase (icon + one word), −/+ and a big blue Done; "Start this step over" and Undo are in the top bar and a one-line tip is at the bottom. The mockup's tool row and tip text differ slightly in wording.
- The pull-up view is a live 3D view with one top handle; the mockup's is a still picture. The 3D grid is plainer than the mockup's.
- M7: Draw now unlocks by rule (grown-up switch, Pencil cup done, already used, or inside the Wall hook lesson). This carries out the M6 note "Draw is unlocked now; lesson-gated unlocking is left to M7". Anyone who already drew a shape keeps Draw (one-time scan of saved builds), so nothing is taken away.
- M7: lesson progress lives inside the build (`project.guide`, saved/journaled like all changes) plus a tiny index in localStorage for the Home cards, so it survives reloads and crashes without a new database.
- M7: the Home screen only loads the lesson list and light data helpers; the step texts, checks and geometry load with the workspace, and the teacher-file maker is its own lazy chunk (Home JS still grew, see the Measurements row).
- M7: `PROJECT_FORMAT` stays 1: teacher instructions are an optional extra field that older apps simply ignore (`readProject` only copies fields it knows).
- M7: the teacher-file maker is in Settings on the Home screen (there is no open build there), so it starts from an empty floor or any build in My builds instead of "the current build"; its steps are plain "I did it" steps (self-checking steps are written in the JSON, documented for teachers).
- M7: lessons are 6–7 steps, each step's check watches the build; a "Skip" is allowed except on the last step, and the last step must really be done: a lesson is never "done" by tapping through.
- M7: the Wall hook lesson draws a flat hook-like shape and a ¼–½ in hole through its flat part (checked by "hole center inside the drawing and goes all the way through"), not a hook curve, because a check can't judge a hook's shape.
- M7: in mm mode each +/− tap is 1 mm, so a lesson size such as "3 in" needs many taps (dragging the handle is the fast way); checks accept 1 mm short so it can be reached. Left as it is (mm mode is the grown-up's choice; inches are the default).
- M7: Home JS grew from 50.8 to 61.4 kB (+21%; gzip 19.4 to 23.0 kB, +18%): the lesson cards, lesson list, light data helpers and the readers for guide and teacher data (they have to be in the saving code). First download is unchanged (+0.1%). Kept the steps, checks and teacher maker out of it.
- M7 (coordinator): accepted the Home JS growth (+18% gzip, about 3.6 kB) rather than marking it Blocked: the owner's size rule is about the first download (unchanged, +0.1%), engine time and memory (unchanged); Home still loads no Three.js, engine or font.

- Before the shape is closed the right card shows the empty floor grid and the hint "Close your shape to pull it up." (no spinner then; a spinner shows only if a closed shape is still being built).
- The tray's Draw tile is a small drawing icon (a yellow dot appears while a drawing is waiting).

M7 (`npm run screens`, 1194×834; only the `m7-*` images were generated, m3–m6 are untouched): `m7-home-lessons.png` (Lessons row: Pencil cup done with a check badge, Wall hook half way with a progress bar, three not started; My builds below), `m7-workspace-step-card.png` (pencil cup, step 5 "Make it a hole" with the second tube selected), `m7-lesson-done.png` ("You did it!" card with a Print button, Ready to print badge), `m7-wallhook-drawing.png` and `m7-wallhook-pull-up.png` (Wall hook lesson in the drawing screen, step 1 mid-drawing and step 2 "Pull it up"), `m7-teacher-steps.png` (the example name-tag file, step 1 of 4), `m7-fit-a-cap-measure.png` (the measuring step with −/+), `m7-draw-locked.png` (locked Draw tile and its note), `m7-settings-teacher.png` (Settings with the teacher-file maker filled in). Differences from the mockups:

- Home: Lessons row matches the mockup (picture card, "1 · Pencil cup", green check badge, blue progress bar and blue outline on the lesson that is under way); the pictures are small inline SVGs, drawn by hand, simpler than the mockup's; cards are 5 across at 1194 px wide. The "Build!" subtitle is "Free building: an empty floor" (the mockup says "Start with an empty floor"), and the My builds tile icons are the old generic shape icons.
- Workspace step card: white rounded card at the top-left of the 3D view like the mockup, but ours has a progress bar of step segments, a small picture of the step on the right and a "Skip ›" button (the mockup has only the number, a title and one sentence); it lies over the top of tall models (the view is not shifted for it). "Start this step over" is in the top bar next to Undo (as in the Draw mockup), not in the card; while a lesson is half done the "Ready to print / Check before printing" badge is hidden.
- Drawing screen: the mockup has only the title "Wall hook" and the two top buttons; ours adds a small step card between the title and the buttons (number, title, sentence, progress). Everything else is the M6 screen.
- Locked Draw: the mockup's Draw tile is dark and active; ours is dimmed with a lock badge (Draw is locked until the first lesson), and tapping it shows a note with a lock icon.
- Not in any mockup: the measuring step, the done card, the teacher steps, the Draw switch and the teacher-file maker in Settings (they reuse the app's cards, Fredoka headings and 48+ px buttons). The Settings panel now scrolls.

## Blocked

(nothing)

M6 unit tests take about 30 s (M5: 7 s): the real-kernel letter tests (every character, closed meshes, memory, fuzz) and ~50 more tests; most of the rest is the per-file jsdom start. The memory test runs 60 builds; the all-characters mesh test is one build per character.

M6 flaky tests found and fixed (test-side only, no product bug): `letters-draw` reload tests polled `window.__cadabraWs` before the hook existed after a reload (helpers now wait for it) and did a second reload before the first build had settled (the M3 "two unsettled opens go Home" guard, working as designed; the test now waits for the build); `saving.spec` "a build that crashed the app twice" waited only 5 s after a reload in WebKit under load, once in about 20 full runs (now 20 s, same assertion).

## Commands

- `npm run dev`: dev server (no service worker)
- `npm run build`: typecheck + production build into `dist/`
- `npm run preview`: serve `dist/` at http://localhost:4173 (test install/offline here)
- `npm run lint` / `npm run typecheck` / `npm run format`
- `npm test`: Vitest unit tests
- `npm run test:e2e`: Playwright in Chromium + WebKit (builds and serves first). One-time: `npx playwright install chromium webkit`. If an old `vite preview` is still running on port 4173, Playwright reuses it and tests the OLD build: stop it first.
- e2e specs import `test` and `expect` from `tests/e2e/fixtures.ts` (not `@playwright/test`) so WebKit pages get the animation-frame watchdog (see Decisions, M4).
- `npm run screens`: screenshots into `docs/screenshots/`
- `npm run icons`: regenerate PNG icons from `public/icons/icon.svg`
- Deploy: push to `main`. One-time: GitHub repo Settings > Pages > Source: GitHub Actions.

## Layout

`src/App.tsx` screen switch (splash/home/workspace); `src/home/` home screen; `src/workspace/` kid workspace (actions, tray, panel, handles); `src/components/` shared UI; `src/state/settings.ts`; `src/log/` error log, breadcrumbs, export; `src/model/` feature tree, units, validation, samples; `src/engine/` kernel core, worker, client; `src/project/` saving, undo, files; `src/print/` printing (zip, STL/3MF, presets, rules); `src/view/` Three.js view (viewer, proxies, picking/dragging, colors); `src/dev/` temporary `?dev` page; `tests/unit` (engine tests use `// @vitest-environment node`), `tests/e2e`.
