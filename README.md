# Cadabra

A free, open-source CAD app that teaches kids to design real, printable parts.
Installs like an app and works fully offline. No accounts, no ads, no tracking, and nothing is ever sent over the network.

- **Cadabra**: kid mode, ages 7-10
- **Cadabra Teen**: preteens and young teens

Status: the kid workspace (Milestone 4), printing (Milestone 5), 3D letters plus draw-and-pull-up (Milestone 6) and lessons plus teacher files (Milestone 7) are built: build with shapes, type a word to make 3D letters, draw your own flat shape with lines, curves and circles and pull it up, then Print to check the model and save an STL or 3MF file for a slicer (flat on the bed, set up for the Bambu P1S). Five short lessons (pencil cup, wall hook, game die, spinner, fit a cap) guide a child step by step, and a teacher can hand out a starter file with written steps. **Cadabra Teen** (Milestone 8) has its own workspace: sketch on a plane or a flat face with lines, rectangles, circles and arcs, type exact sizes, then Extrude, Cut or Revolve, in an editable feature tree with a rollback bar. Fillets, patterns, mirror, STEP export and full sketch constraints come later. See [docs/SPEC.md](docs/SPEC.md) for the plan.

### Engine test page

Add `?dev` to the address (for example `http://localhost:4173/?dev`) to open a temporary page that adds shapes and holes, builds a pencil cup, and shows the 3D model. Drag to turn it, scroll or pinch to zoom, right-drag or two-finger drag to slide.

Everything on it saves by itself. Try: add shapes, close the tab, open it again (it comes back where you left off). Undo and Redo (or Ctrl+Z / Ctrl+Shift+Z) still work after reopening. **Save as file** downloads a `.cadabra` file; **Open file** opens one as a new build.

### Lessons and teacher files

- On the home screen, tap a lesson card. A card at the top of the workspace shows one step at a time and moves on by itself when the build matches ("Nice!"). **Start this step over** goes back to how the step began (Undo brings it back). **Build!** is free building with no steps.
- **Draw** starts locked. It opens after the Pencil cup lesson, inside the Wall hook lesson, or for good with Settings > Grown-up > Draw (anyone who has already drawn a shape keeps it).
- **Teacher files:** Settings > Grown-up > **Make a teacher file**, or see [docs/teacher-files/](docs/teacher-files/README.md) (with an example). Students open the file with **Open**.

### Cadabra Teen

- On the home screen tap **Teen**, then **New part**. Press **Sketch** (or S), pick the Top, Front or Right plane, and draw (Rectangle: two clicks). Orange lines and "?" tags show the sizes still missing: click a tag (or use **Dimension**) and type a size such as `1.5`, `7/8` or `22 mm`, then Enter.
- **Finish sketch**, then choose **Extrude**, **Cut** or **Revolve**, set the depth or angle and press OK. To sketch on the part itself, press Sketch and click a flat face.
- Click a sketch or feature in the **Feature tree** to change it; everything after it rebuilds. Drag the orange **rollback bar** up to see the part step by step; new features go in at the bar. If a step can't be built, it turns red and a message explains why, while the last good part stays on screen.
- Keyboard shortcuts: press **?** (or the Shortcuts button). mm or inches: the switch at the top. **Export** saves an STL or 3MF for printing.

## Try it

Open the website once, then install it:

- **iPad (Safari):** Share button > Add to Home Screen
- **Windows / Mac (Chrome or Edge):** install icon in the address bar
- **Fire tablet (Silk):** menu > Add to Home Screen (best effort)

After the first load it works in airplane mode.

## For developers

Needs Node 22+.

```
npm install
npx playwright install chromium webkit   # once, for the browser tests
npm run dev          # develop
npm run build        # production build into dist/
npm run preview      # serve the build to test install and offline
npm test             # unit tests, including the real CAD engine in Node
npm run test:e2e     # browser tests (Chromium and WebKit)
npm run screens      # save screenshots into docs/screenshots/
```

Pushing to `main` runs the tests and deploys to GitHub Pages.

## Error log

Errors are saved only on the device. A grown-up can open Settings and tap **Export error log** to save a plain text file.

## License

MIT. The Fredoka font is under the SIL Open Font License (see `public/fonts/OFL.txt`).
The CAD engine uses [replicad](https://replicad.xyz) (MIT) and OpenCascade (LGPL 2.1, shipped unmodified as a separate file from `replicad-opencascadejs`); the 3D view uses [Three.js](https://threejs.org) (MIT).
