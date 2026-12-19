# Cadabra spec and milestone plan

Dec 19, 2026 · @David

## Overview

Cadabra is a free, open-source CAD app that teaches kids to design real, printable parts. It has two interfaces on one engine: **kid mode** for ages 7–10, in the spirit of Tinkercad, and **teen mode** for preteens and young teens, a kid-sized version of SolidWorks-style parametric modeling. When a user switches to teen mode, the app’s name changes to Cadabra Teen.

First users are the family’s 8- and 14-year-olds, then friends, family, schools and clubs.

**Version 1 is done when** the 8-year-old can confidently make simple useful items, like a pencil cup or a wall hook, and can find their way around the app without help.

**Guiding rules**

- Reliability over features: kids never lose work and never get stuck.
- Lightweight enough for tablets.
- Built in small, working milestones, each ending at a clean checkpoint, so usage stays modest.
- Nothing gets built without a go-ahead.

## Key decisions

| Topic | Decision |
| --- | --- |
| Platform | Installable web app: opened once from a link, then installed to the home screen or desktop. Runs offline from its own icon. Can be wrapped as a native app later without a rewrite. |
| Devices | iPad, Android tablets, Chromebooks, Windows and Mac. Fire tablets: best effort. Tested on Windows, Mac, iPad and Fire; Chrome on PC stands in for Chromebook and Android. |
| Internet and accounts | Fully offline. No accounts. Projects save on the device; export and import as files. |
| Units | Inches by default, millimeters one tap away. A parent or teacher can change the default. |
| Modeling engine | A real CAD kernel (OpenCascade) running in the browser, shared by both modes. |
| Exports | STL and 3MF for printing; STEP so models open in Fusion, SolidWorks and Solid Edge. |
| Modes | Anyone can switch modes. Models move both ways; teen-only features show as locked blocks in kid mode. |
| Look | Kid mode playful and bright, no mascot, no sound. Teen mode calmer and closer to real CAD. |
| Inputs | Touch first, plus mouse and keyboard shortcuts. |
| Data and privacy | Nothing leaves the device. Errors go to a local log a grown-up can export. |
| Distribution | Free website. |
| License | Free and open source under the MIT license: anyone, including schools, can use, change and share it, as long as they keep the copyright notice. |
| Development | Claude Code on your PC, in a git repo you own. |

## Kid mode (ages 7–10)

Kid mode is built first. It is icon-first with few words, uses big touch targets (at least 48 px), and shows sizes in simple fractions like 2 ¾ in.

**Building**

- Shapes: box, tube, ball, cone and 3D letters. Letters use Fredoka Bold, a rounded, heavy font that is easy to read and prints cleanly. It is free to embed (SIL Open Font License), and the app’s headings use it too.
- Any shape can be a solid or a hole; holes cut away from solids.
- Move with drag handles; resize with + / − buttons that snap to quarter inches; pick a color.
- Copy and remove; a big, always-visible Undo and Redo.
- “Draw and pull up”: draw a closed shape on the floor with line, curve and circle tools, then pull it up to a thickness. It unlocks after the first lessons.
- “Start this step over” resets just the current step.

**Printing**

- Models drop flat onto the build plate automatically.
- A printability check warns about walls too thin, floating parts and models too big for the bed.
- Printer presets, starting with the Bambu P1S.
- Export STL or 3MF for slicing.

**Guardrails**

- Operations that would fail are blocked or fixed automatically, with a friendly message.
- Nothing a kid does can corrupt a project; the last good version is always kept.

**Learning**

- 3–5 lessons at launch: pencil cup, wall hook, game die, spinner and a fit-a-cap measuring challenge.
- A free sandbox.
- Teacher tasks: a starter project file with written instructions inside, opened with “Open a file.”

## Teen mode (preteens and young teens)

Teen mode follows kid mode. It uses real CAD terms with plain hints, like “Fillet (round the edge),” and decimal inches like 0.875 in.

**Sketching**

- Sketch on a plane or a flat face: line, rectangle, circle, arc, trim.
- Dimensions in the first version; full constraints (horizontal, vertical, tangent, coincident, equal) in a later milestone.
- The app shows which sizes are still missing.

**Features**

- Extrude and cut, revolve, fillet and chamfer.
- Shell, holes, patterns and mirror.
- 3D text.

**Feature tree**

- Edit any earlier feature; everything after it rebuilds.
- A rollback bar to step back through how the part was built.
- Fix-it hints: when an edit breaks a later feature, the app explains why in plain words and suggests a fix.

**Other**

- Keyboard shortcuts and mouse support.
- STEP export, so projects open in professional CAD.
- Simple assemblies come in a later milestone.

## Architecture and reliability

Both modes write to the same feature tree, so a kid-mode project is already a teen-mode project underneath. That is what makes switching modes in both directions possible without a rewrite.

**Parts**

- **App shell:** TypeScript web app with an offline service worker so it installs and runs without internet. Hosted free (GitHub Pages or Cloudflare Pages).
- **3D view:** Three.js, with touch gestures for orbit, pan and zoom.
- **Geometry engine:** OpenCascade compiled for the browser (through the replicad library), running in a background worker so the screen never freezes. Provides solids, holes, fillets, shells, text, and STL, 3MF and STEP export.
- **Feature tree:** a plain list of steps with their sizes. The engine rebuilds the shape from it. Kid-mode actions map onto the same steps.
- **Storage:** projects in the browser’s on-device database (IndexedDB). Export and import as a single project file.

**Reliability**

- Autosave after every change.
- Undo and redo history saved with the project, so it survives closing the app.
- Crash recovery: the app reopens exactly where the kid left off.
- The last version that built successfully is always kept; a failed rebuild never replaces it.
- Automated tests for the engine and the main kid flows run on every change, in Chrome and Safari’s engine.

**Error reporting**

- From the first milestone: a local log of errors and the steps just before them, kept on the device.
- Later milestone: a “Something went wrong?” button. Kid mode says “Tell a grown-up something broke” and saves a report with a plain-language summary on top and technical details below. Teen mode lets the teen add what they were trying to do.
- AI fix loop: drop the report into the project and Claude Code reproduces the bug, adds a test and fixes it. Optional later: the button files a GitHub issue and an agent proposes a fix. That needs internet and a parent or teacher switch.
- Every fix is reviewed by a person before it reaches kids.

## Milestones

Each milestone is sized to fit one working session and ends with something that runs, a test pass and a commit. Kid mode v1 (milestones 1–7) is the “few weekends” target. Nothing starts without a go-ahead.

**Kid mode v1**

1. **Setup:** repo, app shell that installs and works offline, automated tests, free hosting, local error log. Check: installs on iPad, PC, Mac and Fire.
2. **Engine core:** feature tree, background geometry engine, box, tube, ball and cone, holes, rebuild. Check: an engine stress test passes.
3. **Saving and undo:** autosave, undo that survives restarts, crash recovery, project file export and import.
4. **Kid workspace:** home screen, shape tray, touch handles, + / − sizes in inches, colors, copy and remove. Check: the 8-year-old can build a pencil cup with help.
5. **Printing:** flat on the bed, printability check, P1S preset, STL and 3MF export. Check: a real print on the P1S.
6. **3D letters and draw-and-pull-up:** lettering, plus line, curve and circle sketching with quarter-inch snapping.
7. **Lessons and teacher files:** the five lessons, a sandbox, teacher starter files with instructions. Check: both kids test it; the 8-year-old meets the “done” goal.

**Teen mode**

8. **Sketch and features:** sketch with dimensions; extrude, cut and revolve; editable feature tree with rollback bar.
9. **More features:** fillet, chamfer, shell, holes, patterns, mirror, 3D text; fix-it hints.
10. **Mode switching and STEP:** models move between modes, locked blocks in kid mode, STEP export. Check: a project opens in Fusion or Solid Edge.
11. **Full sketch constraints.**
12. **Error button and AI fix loop.**

**Later:** simple assemblies, more lessons, native app wrappers if needed.

## Risks and open questions

**Risks**

- **Engine size and speed:** the CAD engine is a 10–20 MB first download and slower on Fire tablets. Fallback: lighter settings on slow devices; Fire stays best effort.
- **Fillets and shells can fail on some shapes.** Fallback: kid mode blocks them or retries smaller; teen mode shows a fix-it hint and keeps the last good model.
- **Touch editing in 3D is hard to get right for small hands.** Fallback: test with the 8-year-old at milestone 4 before building more.
- **iPad browser limits:** iPadOS can clear storage for web apps that go unused for weeks. Fallback: remind kids to export, and consider a native wrapper later.
- **Untested devices:** Chromebook and Android rely on Chrome-on-PC testing until one can be borrowed.

**Open questions**

- [ ] Before any public or app store release, check the name “Cadabra” with a trademark search, and check app store and domain availability. A quick web search found no existing CAD app by that name, but it is a common word.
