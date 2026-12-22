// Cadabra Teen's workspace: sketches with typed sizes, and ordered features (extrude, cut,
// revolve, hole, fillet, chamfer, shell, 3D text, patterns, mirror) in an editable feature tree with a
// rollback bar. Like the kid workspace, every change goes through the ProjectEditor (undo, autosave, crash recovery), and the engine
// keeps showing the last model that built.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { EngineClient, type EngineSnapshot } from '../engine/client';
import type { Bounds } from '../engine/core';
import { track } from '../log/breadcrumbs';
import { newId, type FeatureTree } from '../model/featureTree';
import { flatFaceAt } from '../model/meshFaces';
import { addCon, CON_LABELS, removeCon, setAngle, type ConResult } from '../model/sketchCons';
import { deleteEntities, removeDim, setDim, type NewDim } from '../model/sketchEdit';
import { BASE_PLANES, faceSide, planeOnFace, planeY } from '../model/sketchGeom';
import { CURVED_FACE_NOTE, PLANE_CHOICES } from '../model/sketchPlanes';
import { withoutStale } from '../model/sketchRules';
import { sketchStatus } from '../model/sketchSolve';
import { shownSketches, sketchesBox } from '../model/sketchShow';
import { sketchTags } from '../model/sketchTags';
import { newSketch } from '../model/sketchEdit';
import {
  activeItems,
  copyableBefore,
  defaultSketchFor,
  deleteItems,
  dependentsOf,
  findItem,
  findSketch,
  hasContent,
  hasSolid,
  insertItem,
  isCopyFeature,
  isEditFeature,
  isFeature,
  nextName,
  renameItem,
  replaceItem,
  rollbackOf,
  rolledBackTo,
  setRollback,
  setSuppressed,
  teenItems,
} from '../model/teenTree';
import {
  AXIS_Y,
  type BasePlane,
  type CircularItem,
  type EditFeature,
  type HoleItem,
  type MirrorItem,
  type PlaneRef,
  type SketchFeature,
  type SketchItem,
  type SketchPlane,
  type TeenFeature,
  type TeenItem,
  type TextItem,
  type V3,
} from '../model/teenTypes';
import type { EditorSnapshot, ProjectEditor } from '../project/editor';
import { closeBuild } from '../project/launch';
import { noteSettled } from '../project/session';
import { presetById } from '../print/presets';
import { checkPrintable, EMPTY_ANALYSIS } from '../print/rules';
import type { Mode, Unit } from '../state/settings';
import { formatLength, parseLength } from '../model/units';
import { ModelView } from '../view/ModelView';
import type { Viewer } from '../view/Viewer';
import { CubeLogo, RedoIcon, UndoIcon, PlusIcon, MinusIcon } from '../components/Icons';
import { PrintSheet, type PrintCheck } from '../workspace/PrintSheet';
import { readTeenEdit, writeTeenEdit } from './editFlag';
import { FeaturePanel, KIND_HINT, KIND_TITLE, type PicksInfo } from './FeaturePanel';
import { foundPicks, keepPicks, pickCount, togglePick, type Tapped } from '../model/partPicks';
import { edgesOfFace, wholeEdge } from '../model/partRefs';
import {
  axisOfFace,
  holeFace,
  mirrorAcross,
  NOT_ROUND_NOTE,
  startGap,
  tapHole,
  tapText,
  textAt,
} from '../model/placing';
import { findFace } from '../model/partRefs';
import { nothingPicked, type PlaceInfo } from './CopyFields';
import { FixBox, useFixIts } from './FixIts';
import { againLabel, type Fix } from '../model/fixIts';
import { PlaceOverlay } from './PlaceOverlay';
import { faceAt, onPlaneAt, partAt, PickOverlay, usePartTopo, watchTaps } from './PartPicker';
import { SketchInteraction, type DimAsk, type Pick, type Tool } from './SketchInteraction';
import { PREMADE_KINDS, PREMADE_LABELS, type PremadeKind } from '../model/premade';
import { ShapeIcon } from '../workspace/ShapeIcons';
import { TurnControls } from '../workspace/TurnControls';
import { layDown, rotOf, stepRot, straighten, turnTree, withoutTurn } from '../model/rotation';
import { PlanesOverlay, SketchOverlay } from './SketchOverlay';
import { SketchPanel, type DrawLength } from './SketchPanel';
import type { PairKind } from './ConstraintCard';
import { DoneSketches, doneSketchAt } from './DoneSketches';
import {
  ArcIcon,
  CircleIcon,
  ConstrainIcon,
  DimIcon,
  ExportIcon,
  FacePickIcon,
  FitIcon,
  FrontPlaneIcon,
  ItemIcon,
  KeysIcon,
  LineIcon,
  RectIcon,
  RightPlaneIcon,
  SelectIcon,
  SketchIcon,
  TopPlaneIcon,
  TrimIcon,
} from './TeenIcons';
import { KidShapesPanel } from './KidShapesPanel';
import { TreePanel } from './TreePanel';
import { ProblemButton } from '../components/ProblemButton';
import './teen.css';

declare global {
  interface Window {
    /** Test hook for Playwright. */
    __cadabraTeen?: {
      snapshot: () => EngineSnapshot;
      tree: () => FeatureTree;
      mode: () => string;
      /** Page position of a point (mm) on the open sketch's plane. */
      sketchPoint: (x: number, y: number) => { x: number; y: number } | null;
      /** Page position of a point in the model (mm). */
      screenPoint: (x: number, y: number, z: number) => { x: number; y: number } | null;
      countModelPixels: () => number;
      /** Does a ray through this page point hit the model? */
      hitsModel: (x: number, y: number) => boolean;
    };
  }
}

interface Props {
  editor: ProjectEditor;
  unit: Unit;
  printerId: string;
  notice?: string | null;
  onHome: () => void;
  onMode: (m: Mode) => void;
  onUnit: (u: Unit) => void;
}

type WsMode =
  | { kind: 'part' }
  | { kind: 'pick'; face?: boolean }
  | { kind: 'sketch'; id: string }
  | { kind: 'feature'; draft: TeenFeature; isNew: boolean }
  | { kind: 'next'; sketchId: string }
  | { kind: 'item'; id: string }
  | { kind: 'confirm'; id: string; dependents: string[] }
  | { kind: 'check' }
  /** About the shapes made in kid mode (they are only looked at here). */
  | { kind: 'kid' };

const PLANE_WORDS: Record<BasePlane, string> = {
  top: 'the Top plane',
  front: 'the Front plane',
  right: 'the Right plane',
};

const PLANE_ICON: Record<BasePlane, () => preact.JSX.Element> = {
  top: () => <TopPlaneIcon />,
  front: () => <FrontPlaneIcon />,
  right: () => <RightPlaneIcon />,
};

function whereText(sk: SketchItem): string {
  return 'base' in sk.on ? `on ${PLANE_WORDS[sk.on.base]}` : `on a ${sk.on.face} face`;
}

const SKETCH_TOOLS: {
  tool: Tool;
  label: string;
  hint?: string;
  key: string;
  icon: preact.JSX.Element;
}[] = [
  { tool: 'select', label: 'Select', key: 'V', icon: <SelectIcon /> },
  { tool: 'line', label: 'Line', key: 'L', icon: <LineIcon /> },
  { tool: 'rect', label: 'Rectangle', key: 'R', icon: <RectIcon /> },
  { tool: 'circle', label: 'Circle', key: 'C', icon: <CircleIcon /> },
  { tool: 'arc', label: 'Arc', key: 'A', icon: <ArcIcon /> },
  { tool: 'shapes', label: 'Shapes', key: 'P', icon: <ShapeIcon kind="hexagon" size={26} /> },
];

/** Features made from a sketch, and features that change the part, in toolbar order. */
const SKETCH_FEATURES: { kind: SketchFeature['kind']; key: string }[] = [
  { kind: 'extrude', key: 'E' },
  { kind: 'cut', key: 'X' },
  { kind: 'revolve', key: 'R' },
];
const EDIT_FEATURES: { kind: EditFeature['kind']; key: string }[] = [
  { kind: 'fillet', key: 'B' },
  { kind: 'chamfer', key: 'C' },
  { kind: 'shell', key: 'L' },
];
type CopyKind = 'pattern' | 'circular' | 'mirror';
const COPY_FEATURES: { kind: CopyKind; key: string; label: string }[] = [
  { kind: 'pattern', key: 'P', label: 'Pattern' },
  { kind: 'circular', key: 'O', label: 'Circular' },
  { kind: 'mirror', key: 'M', label: 'Mirror' },
];
/** Features placed by tapping a face of the part (the face stays as it is). */
type PlacedFeature = HoleItem | TextItem | CircularItem | MirrorItem;
const isPlaced = (f: TeenFeature): f is PlacedFeature =>
  f.kind === 'hole' || f.kind === 'text' || f.kind === 'circular' || f.kind === 'mirror';
const PICK_CHIP: Record<EditFeature['kind'], string> = {
  fillet: 'Tap the edges to round',
  chamfer: 'Tap the edges to cut at a slant',
  shell: 'Tap the flat faces to open',
};
const NOTHING_HOVERED: { edges: number[]; faces: number[] } = { edges: [], faces: [] };

const SHORTCUTS: [string, string][] = [
  ['S', 'New sketch'],
  ['E / X / R', 'Extrude / Cut / Revolve'],
  ['H / T', 'Hole / Text'],
  ['B / C / L', 'Fillet / Chamfer / Shell'],
  ['P / O / M', 'Pattern / Circular pattern / Mirror'],
  ['V or Esc', 'Select (in a sketch)'],
  ['L / R / C / A', 'Line / Rectangle / Circle / Arc'],
  ['P (in a sketch)', 'Shapes: triangle, square, rectangle, pentagon, hexagon, octagon'],
  ['D', 'Dimension: set a size'],
  ['T (in a sketch)', 'Trim: cut off extra'],
  [
    'K (in a sketch)',
    'Constrain: keep lines flat, upright, parallel, square, equal or at an angle',
  ],
  ['Enter', 'Finish sketch'],
  ['Delete', 'Delete what is picked'],
  ['Ctrl+Z / Ctrl+Y', 'Undo / Redo'],
  ['F', 'Fit the part in view'],
  ['1 / 2 / 3 / 0', 'Top / Front / Right / 3D view'],
  ['?', 'This list'],
];

export default function TeenWorkspace({
  editor,
  unit,
  printerId,
  notice,
  onHome,
  onMode,
  onUnit,
}: Props) {
  const client = useMemo(() => new EngineClient(), []);
  const [engine, setEngine] = useState(client.snapshot);
  const [ed, setEd] = useState<EditorSnapshot>(editor.snapshot);
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const [mode, setWsMode] = useState<WsMode>(() => {
    const id = readTeenEdit(editor.project.id);
    return id && findSketch(editor.tree, id) ? { kind: 'sketch', id } : { kind: 'part' };
  });
  const [tool, setTool] = useState<Tool>('line');
  const [shapeKind, setShapeKind] = useState<PremadeKind>('hexagon');
  const [selection, setSelection] = useState<Pick>(null);
  const [ask, setAsk] = useState<DimAsk | null>(null);
  // Milestone 11: a constraint waiting for its second line, and "put the cursor in the angle box".
  const [waiting, setWaiting] = useState<PairKind | null>(null);
  const [focusAngle, setFocusAngle] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [, setTick] = useState(0);
  const [printOpen, setPrintOpen] = useState(false);
  const [keysOpen, setKeysOpen] = useState(false);
  const [noteShown, setNoteShown] = useState(notice ?? null);
  const [check, setCheck] = useState<PrintCheck>({ status: 'checking' });
  // Fix 1: a length typed for the next line while the Line tool is drawing.
  const [lenText, setLenText] = useState('');
  const [lenBad, setLenBad] = useState(false);
  const lenInput = useRef<HTMLInputElement>(null);
  const interaction = useRef<SketchInteraction | null>(null);
  const [sketchIt, setSketchIt] = useState<SketchInteraction | null>(null);
  const settled = useRef(false);
  const printer = presetById(printerId);

  const tree = ed.project.tree;
  const items = teenItems(tree);

  // What is shown: a feature being made or changed is previewed; a sketch being edited
  // shows the part as it was just before that sketch.
  const work = useMemo(() => {
    if (mode.kind !== 'feature') return tree;
    // Nothing picked yet: there is nothing to build, so the part stays as it is.
    if (mode.isNew && isEditFeature(mode.draft) && pickCount(mode.draft) === 0) return tree;
    if (mode.isNew && nothingPicked(mode.draft)) return tree;
    return mode.isNew ? insertItem(tree, mode.draft) : replaceItem(tree, mode.draft);
  }, [tree, mode]);
  const shownTree = useMemo(() => {
    if (mode.kind === 'sketch') {
      const i = teenItems(work).findIndex((x) => x.id === mode.id);
      return i >= 0 ? rolledBackTo(work, i) : work;
    }
    if (mode.kind === 'feature' && !mode.isNew) {
      const i = teenItems(work).findIndex((x) => x.id === mode.draft.id);
      // Edges and faces are picked on the part as this step makes it, without later steps.
      if (i >= rollbackOf(work) || isEditFeature(mode.draft) || isPlaced(mode.draft))
        return rolledBackTo(work, i + 1);
    }
    return work;
  }, [work, mode]);

  const stored = mode.kind === 'sketch' ? findSketch(tree, mode.id) : null;
  // Constraints that an older Cadabra broke (it doesn't know them) are left out; nothing moves.
  const sketch = useMemo(() => (stored ? withoutStale(stored) : null), [stored]);
  const status = useMemo(() => (sketch ? sketchStatus(sketch) : null), [sketch]);
  const tags = useMemo(
    () => (sketch && status ? sketchTags(sketch, status) : undefined),
    [sketch, status],
  );
  const typedMm = (() => {
    const mm = lenText.trim() ? parseLength(lenText, unit) : null;
    return mm !== null && mm > 0 ? mm : null;
  })();

  // Fix 1: finished sketches stay drawn (and can be tapped) until a feature uses them. Not in
  // the Check tab: there the part is shown turned for the print bed.
  const failedIds = engine.errors.map((e) => e.featureId).join('|');
  const doneSketches = useMemo(
    () =>
      mode.kind === 'sketch' || mode.kind === 'check'
        ? []
        : shownSketches(shownTree, new Set(failedIds.split('|').filter(Boolean))),
    [shownTree, failedIds, mode.kind],
  );

  // Milestone 9: picking edges and faces for a fillet, chamfer or shell. They come from the
  // part just before that step.
  const editing = mode.kind === 'feature' && isEditFeature(mode.draft) ? mode.draft : null;
  // Milestone 9b: a hole, circular pattern or mirror can be placed by tapping the part too.
  const placing = mode.kind === 'feature' && isPlaced(mode.draft) ? mode.draft : null;
  const editId = editing?.id ?? placing?.id ?? null;
  const before = useMemo(() => {
    if (!editId) return null;
    const i = teenItems(tree).findIndex((x) => x.id === editId);
    return i < 0 ? tree : rolledBackTo(tree, i);
  }, [tree, editId]);
  const topo = usePartTopo(client, before);
  const found = useMemo(
    () => (editing && topo.status === 'ready' ? foundPicks(editing, topo.topo, topo.sources) : []),
    [editing, topo],
  );
  const pickedNow = [...new Set(found.flatMap((f) => (f.ok ? f.at : [])))];
  const [hover, setHover] = useState(NOTHING_HOVERED);
  // The hole whose distances are shown, and "mirror across a face" waiting for its tap.
  const [spot, setSpot] = useState<string | null>(null);
  const [wantsFace, setWantsFace] = useState(false);
  const holeAt = useMemo(
    () =>
      placing?.kind === 'hole' && topo.status === 'ready'
        ? holeFace(placing, topo.topo, topo.sources)
        : null,
    [placing, topo],
  );
  /** Where the text goes: the face it is on, or a plane. */
  const textOn = useMemo(() => {
    const on = placing?.kind === 'text' ? placing.on : undefined;
    if (!on) return null;
    if ('base' in on) return { face: null, plane: BASE_PLANES[on.base] };
    return topo.status === 'ready' ? holeFace(on, topo.topo, topo.sources) : null;
  }, [placing, topo]);
  const placeFace = holeAt?.face ?? textOn?.face ?? null;
  const mirrorFace = useMemo(() => {
    if (placing?.kind !== 'mirror' || !('face' in placing.plane) || topo.status !== 'ready')
      return null;
    const r = findFace(placing.plane.face, topo.topo, topo.sources);
    return r.ok ? r.at[0]! : null;
  }, [placing, topo]);

  const now = {
    tree,
    mode,
    tool,
    unit,
    sketch,
    shapeKind,
    typedMm,
    doneSketches,
    selection,
    waiting,
  };
  const live = useRef(now);
  live.current = now;

  const setMode = (m: WsMode) => {
    setWsMode(m);
    setNote(null);
    setSpot(null);
    setWantsFace(false);
    if (m.kind !== 'sketch') {
      setAsk(null);
      setSelection(null);
      setWaiting(null);
    }
  };

  useEffect(() => {
    const off = client.subscribe(setEngine);
    return () => {
      off();
      client.dispose();
    };
  }, [client]);

  useEffect(() => {
    settled.current = false;
    setEd(editor.snapshot);
    return editor.subscribe(setEd);
  }, [editor]);

  // "Turn part" is how the part sits on the print bed: the view shows it turned only in the
  // Check tab (elsewhere faces, sketches and planes stay in the part's own frame).
  const viewTree = useMemo(
    () => (mode.kind === 'check' ? shownTree : withoutTurn(shownTree)),
    [shownTree, mode.kind],
  );
  useEffect(() => client.build(viewTree), [viewTree, client]);

  // Undo can take away the sketch being edited, or the item in the panel.
  useEffect(() => {
    if (mode.kind === 'sketch' && !findSketch(tree, mode.id)) setMode({ kind: 'part' });
    if ((mode.kind === 'item' || mode.kind === 'confirm') && !findItem(tree, mode.id))
      setMode({ kind: 'part' });
    if (mode.kind === 'feature' && !mode.isNew && !findItem(tree, mode.draft.id))
      setMode({ kind: 'part' });
    if (mode.kind === 'next' && !findSketch(tree, mode.sketchId)) setMode({ kind: 'part' });
  }, [tree, mode]);

  // A reload while sketching comes back into the sketch.
  useEffect(() => {
    writeTeenEdit(
      mode.kind === 'sketch' ? { projectId: editor.project.id, sketchId: mode.id } : null,
    );
  }, [mode, editor]);

  const shown =
    engine.status === 'error' ||
    (engine.status === 'ready' && (engine.model !== null || engine.errors.length > 0)) ||
    (engine.status === 'ready' && !hasContent(shownTree));
  useEffect(() => {
    if (shown && !settled.current) {
      settled.current = true;
      noteSettled();
    }
  }, [shown]);

  // Print check, a moment after the last change.
  useEffect(() => {
    if (!hasContent(tree)) {
      setCheck({ status: 'done', analysis: EMPTY_ANALYSIS, preview: null });
      return;
    }
    setCheck({ status: 'checking' });
    let stale = false;
    const timer = setTimeout(() => {
      client.check(tree, printer.volume).then(
        (r) => {
          if (stale) return;
          setCheck(
            r.ok
              ? { status: 'done', analysis: r.analysis, preview: r.preview }
              : { status: 'failed' },
          );
        },
        () => !stale && setCheck({ status: 'failed' }),
      );
    }, 600);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [tree, printer, client]);
  const issues = check.status === 'done' ? checkPrintable(check.analysis, printer) : null;

  // Milestone 9b: copies can make the part a lot bigger. When some of it lands off screen, the
  // whole part is brought into view (never when it only shrinks or stays the same size).
  const extent = useRef<Bounds | null>(null);
  const modelBounds = engine.model?.bounds ?? null;
  const copying = mode.kind === 'feature' && isCopyFeature(mode.draft);
  useEffect(() => {
    const was = extent.current;
    extent.current = modelBounds;
    if (!viewer || !copying || !was || !modelBounds) return;
    const { min, max } = modelBounds;
    const grew = [0, 1, 2].some(
      (i) => min[i]! < was.min[i]! - 0.01 || max[i]! > was.max[i]! + 0.01,
    );
    if (!grew) return;
    for (const x of [min[0], max[0]])
      for (const y of [min[1], max[1]])
        for (const z of [min[2], max[2]]) viewer.ensureVisible({ x, y, z });
  }, [modelBounds, viewer, copying]);

  // --- Sketch editing -----------------------------------------------------------------

  const commitSketch = (sk: SketchItem, mergeKey?: string) => {
    editor.change(replaceItem(editor.tree, sk), mergeKey);
  };

  // Layout effects: the tools must be ready the moment the screen shows the sketch (a plain
  // effect waits for the next frame, and a quick click could land on the old tools).
  useLayoutEffect(() => {
    if (!viewer || mode.kind !== 'sketch') return;
    const id = mode.id;
    const it = new SketchInteraction({
      viewer,
      sketch: () => {
        const sk = findSketch(editor.tree, id);
        return sk && withoutStale(sk);
      },
      tool: () => live.current.tool,
      shape: () => live.current.shapeKind,
      unit: () => live.current.unit,
      commit: (sk, key) => {
        setNote(null);
        commitSketch(sk, key);
      },
      select: (p) => {
        setSelection(p);
        setAsk(p && 'entity' in p ? { kind: 'entity', id: p.entity } : null);
      },
      askDim: (a) => {
        track('dimension');
        setAsk(a);
        setSelection(a.kind === 'entity' ? { entity: a.id } : null);
      },
      pickLine: (line) => pickLine.current(line),
      note: (t) => setNote(t),
      changed: () => setTick((n) => n + 1),
      typedLength: () => live.current.typedMm,
      typedUsed: () => {
        setLenText('');
        setLenBad(false);
      },
    });
    interaction.current = it;
    setSketchIt(it);
    return () => {
      it.dispose();
      interaction.current = null;
      setSketchIt(null);
    };
  }, [viewer, mode.kind === 'sketch' ? mode.id : null, editor]);

  // Look straight at the sketch when it opens.
  const lookAtSketch = (sk: SketchItem) => {
    if (!viewer) return;
    const p = sk.plane;
    const y = planeY(p);
    viewer.lookFrom({ x: p.n[0], y: p.n[1], z: p.n[2] }, { x: y[0], y: y[1], z: y[2] });
  };
  const sketchIdOpen = mode.kind === 'sketch' ? mode.id : null;
  useLayoutEffect(() => {
    const sk = sketchIdOpen && findSketch(editor.tree, sketchIdOpen);
    if (sk) lookAtSketch(sk);
  }, [sketchIdOpen, viewer]);

  const chooseTool = (t: Tool, keep = false) => {
    track(`tool ${t}`);
    setTool(t);
    interaction.current?.reset();
    setNote(null);
    setLenText('');
    setWaiting(null);
    if (t === 'con') {
      setAsk(null);
      // Only a line picked on purpose (with Select) is taken along.
      if (tool !== 'select' && !keep) setSelection(null);
    }
    if (selection && 'entity' in selection && selection.more) setSelection(null);
  };

  // Fix 1: the "Next line" length box shows while a line is being drawn.
  const chainOn =
    mode.kind === 'sketch' && tool === 'line' && (sketchIt?.preview.placed.length ?? 0) > 0;
  useEffect(() => {
    if (!chainOn) {
      setLenText('');
      setLenBad(false);
    }
  }, [chainOn]);
  const liveLen = (() => {
    const p = sketchIt?.preview;
    const from = p?.placed.at(-1);
    if (!p || !from || !p.hover) return null;
    const d = Math.hypot(p.hover[0] - from[0], p.hover[1] - from[1]);
    return d > 1e-6 ? d : null;
  })();
  const drawLength: DrawLength | null = chainOn
    ? {
        text: lenText,
        live: liveLen,
        bad: lenBad,
        inputRef: lenInput,
        onText: (t) => {
          setLenText(t);
          setLenBad(false);
        },
        onEnter: () => {
          if (!lenText.trim()) return;
          if (typedMm === null) {
            setLenBad(true);
            return;
          }
          track('typed line length');
          interaction.current?.placeTyped();
        },
        onClear: () => {
          setLenText('');
          setLenBad(false);
        },
      }
    : null;

  const startSketchOn = (plane: SketchPlane, on: PlaneRef) => {
    const id = newId();
    const sk = newSketch(id, nextName(editor.tree, 'sketch'), plane, on);
    track(`new sketch (${'base' in on ? on.base : on.face})`);
    editor.change(insertItem(editor.tree, sk));
    setTool('line');
    setMode({ kind: 'sketch', id });
  };

  const openSketch = (id: string) => {
    track('edit sketch');
    setTool('select');
    setMode({ kind: 'sketch', id });
  };

  const finishSketch = () => {
    if (mode.kind !== 'sketch') return;
    const sk = findSketch(editor.tree, mode.id);
    track('finish sketch');
    if (sk && sk.entities.length === 0) {
      editor.change(deleteItems(editor.tree, [sk.id]));
      setMode({ kind: 'part' });
      return;
    }
    if (sk && dependentsOf(editor.tree, sk.id).length === 0)
      setMode({ kind: 'next', sketchId: sk.id });
    else setMode({ kind: 'part' });
    // Fix 1: the finished sketch stays in view (it is drawn until something is made from it).
    viewer?.fitToModel(
      sk && dependentsOf(editor.tree, sk.id).length === 0 ? sketchesBox([sk]) : null,
    );
  };

  const onSetDim = (target: NewDim, mm: number) => {
    const sk = live.current.sketch;
    if (!sk) return;
    const r = setDim(sk, target, mm);
    if (r.ok) {
      track(`set size ${target.t}`);
      setNote(null);
      commitSketch(r.sketch);
    } else setNote(r.why);
  };

  // --- Constraints (Milestone 11) -----------------------------------------------------

  const pickLines = (e: string | null, more?: string) => {
    setSelection(e ? { entity: e, ...(more ? { more } : {}) } : null);
    // With the Constrain tool the panel is about constraints only (no size box taking the keys).
    setAsk(e && !more && live.current.tool !== 'con' ? { kind: 'entity', id: e } : null);
    setNote(null);
  };
  const constrained = (what: string, r: ConResult) => {
    if (r.ok) {
      track(`constraint ${what}`);
      setNote(null);
      if (r.sketch !== live.current.sketch) commitSketch(r.sketch);
    } else setNote(r.why);
  };
  /** A line tapped with the Constrain tool: up to two are picked. Tapping one again lets it go;
   * a third one starts over with that line. */
  const pickLine = useRef<(id: string) => void>(() => undefined);
  pickLine.current = (id) => {
    const { sketch: sk, selection: s, waiting: w } = live.current;
    if (!sk) return;
    const one = s && 'entity' in s && sk.entities.some((x) => x.id === s.entity && x.t === 'line');
    if (!one) return pickLines(id);
    if (id === s.entity) return w ? undefined : pickLines(s.more ?? null);
    if (id === s.more) return pickLines(s.entity);
    if (s.more) return pickLines(id);
    pickLines(s.entity, id);
    setFocusAngle(w === 'ang');
    setWaiting(null);
    if (w && w !== 'ang') constrained(CON_LABELS[w], addCon(sk, w, s.entity, id));
  };
  const selectedLines = (): [string, string | undefined] | null =>
    selection && 'entity' in selection ? [selection.entity, selection.more] : null;

  // --- Features ---------------------------------------------------------------------

  /** A fillet, chamfer or shell: what it changes is picked next, on the part. */
  const newEdit = (kind: EditFeature['kind']) => {
    const t = editor.tree;
    if (!hasSolid(t)) {
      setMode({ kind: 'part' });
      setNote(`${KIND_TITLE[kind]} changes a part, and there is none yet. Make an Extrude first.`);
      return;
    }
    track(`new ${kind}`);
    const base = { id: newId(), name: nextName(t, kind) };
    const inch = unit === 'in';
    const size = inch ? 3.175 : kind === 'shell' ? 2 : 3;
    setMode({
      kind: 'feature',
      isNew: true,
      draft:
        kind === 'fillet'
          ? { ...base, kind, edges: [], r: size }
          : kind === 'chamfer'
            ? { ...base, kind, edges: [], d: size }
            : { ...base, kind, faces: [], t: size },
    });
  };

  const newFeature = (kind: SketchFeature['kind'], sketchId?: string) => {
    const t = editor.tree;
    const sk = sketchId ? findSketch(t, sketchId) : defaultSketchFor(t);
    if (!sk) {
      setMode({ kind: 'part' });
      setNote('Draw a sketch first: press Sketch and pick a plane.');
      return;
    }
    track(`new ${kind}`);
    const base = { id: newId(), name: nextName(t, kind), sketch: sk.id };
    const inch = unit === 'in';
    const draft: TeenFeature =
      kind === 'extrude'
        ? { ...base, kind, depth: inch ? 12.7 : 10 }
        : kind === 'cut'
          ? { ...base, kind, depth: inch ? 6.35 : 5, through: true }
          : { ...base, kind, axis: AXIS_Y, angle: 360 };
    setMode({ kind: 'feature', draft, isNew: true });
  };

  /** The part's middle has to be measured again: the Check tab shows it turned. */
  const recentre = useRef<string | null>(null);
  /** A hole, a pattern, a circular pattern or a mirror. */
  const newOnPart = (kind: 'hole' | CopyKind) => {
    const t = editor.tree;
    if (!hasSolid(t)) {
      setMode({ kind: 'part' });
      setNote(`${KIND_TITLE[kind]} changes a part, and there is none yet. Make an Extrude first.`);
      return;
    }
    track(`new ${kind}`);
    const base = { id: newId(), name: nextName(t, kind) };
    const inch = unit === 'in';
    // Copy what was being looked at, or else the newest step that can be copied.
    const can = copyableBefore(t, rollbackOf(t));
    const last = can.find((x) => x.id === activeId) ?? can.at(-1);
    const of = last ? [last.id] : [];
    const bounds = engine.model?.bounds;
    const mid = [0, 1, 2].map((i) =>
      bounds ? Math.round((bounds.min[i]! + bounds.max[i]!) * 5000) / 10000 : 0,
    ) as V3;
    if (kind === 'circular') recentre.current = mode.kind === 'check' ? base.id : null;
    const draft: TeenFeature =
      kind === 'hole'
        ? {
            ...base,
            kind,
            at: [],
            d: inch ? 6.35 : 5,
            depth: inch ? 6.35 : 5,
            through: true,
          }
        : kind === 'pattern'
          ? {
              ...base,
              kind,
              of,
              a: { to: 'right', n: 2, gap: startGap(t, of, 'right', inch ? 3.175 : 1) },
            }
          : kind === 'circular'
            ? { ...base, kind, of, axis: { o: mid, x: [0, 0, 1] }, n: 4, angle: 360 }
            : {
                ...base,
                kind,
                of,
                plane: { base: 'right' },
                // A flipped copy of a part with text on it would read backwards.
                ...(activeItems(t).some((x) => x.kind === 'text' && !x.suppressed)
                  ? {}
                  : { whole: true }),
              };
    setMode({ kind: 'feature', isNew: true, draft });
  };
  /** 3D text: on a face that is tapped next, or, with no part yet, on the Top plane. */
  const newText = () => {
    const t = editor.tree;
    track('new text');
    const inch = unit === 'in';
    setMode({
      kind: 'feature',
      isNew: true,
      draft: {
        id: newId(),
        kind: 'text',
        name: nextName(t, 'text'),
        text: 'Hello',
        size: inch ? 9.525 : 10,
        depth: inch ? 1.5875 : 1.5,
        ...(hasSolid(t) ? {} : { on: { base: 'top' } }),
        x: 0,
        y: 0,
      },
    });
  };
  useLayoutEffect(() => {
    if (placing?.kind !== 'circular' || recentre.current !== placing.id) return;
    if (topo.status !== 'ready' || mode.kind !== 'feature') return;
    recentre.current = null;
    const b = topo.model.bounds;
    if (!b) return;
    const o = [0, 1, 2].map((i) => Math.round((b.min[i]! + b.max[i]!) * 5000) / 10000) as V3;
    setWsMode({ ...mode, draft: { ...placing, axis: { ...placing.axis, o } } });
  }, [topo, placing]);

  const okFeature = () => {
    if (mode.kind !== 'feature') return;
    track(mode.isNew ? `add ${mode.draft.kind}` : `change ${mode.draft.kind}`);
    editor.change(
      mode.isNew ? insertItem(editor.tree, mode.draft) : replaceItem(editor.tree, mode.draft),
    );
    setMode({ kind: 'part' });
  };

  const pickItem = (item: TeenItem) => {
    if (mode.kind === 'sketch' && item.id === mode.id) return;
    if (item.kind === 'sketch') setMode({ kind: 'item', id: item.id });
    else setMode({ kind: 'feature', draft: item, isNew: false });
  };
  const openItem = (item: TeenItem) => {
    if (item.kind === 'sketch') openSketch(item.id);
    else setMode({ kind: 'feature', draft: item, isNew: false });
  };

  const askDelete = (id: string) => {
    const t = editor.tree;
    const item = findItem(t, id);
    if (!item) return;
    const deps = dependentsOf(t, id).map((f) => f.id);
    if (deps.length > 0) {
      setMode({ kind: 'confirm', id, dependents: deps });
      return;
    }
    track(`delete ${item.kind}`);
    editor.change(deleteItems(t, [id]));
    setMode({ kind: 'part' });
  };

  const goHome = () => {
    writeTeenEdit(null);
    void closeBuild(editor).finally(onHome);
  };

  const view = (k: 'top' | 'front' | 'right' | '3d') => {
    if (!viewer) return;
    track(`view ${k}`);
    if (k === 'top') viewer.lookFrom({ x: 0, y: 0, z: 1 }, { x: 0, y: 1, z: 0 });
    else if (k === 'front') viewer.lookFrom({ x: 0, y: -1, z: 0 }, { x: 0, y: 0, z: 1 });
    else if (k === 'right') viewer.lookFrom({ x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
    else viewer.fitToModel(sketchesBox(live.current.doneSketches));
  };

  // Picking a plane: a base plane from the panel, or a flat face of the part in the view.
  useLayoutEffect(() => {
    if (!viewer || mode.kind !== 'pick') return;
    const hook = (e: PointerEvent) => {
      if (e.button !== 0) return false;
      const hit = viewer.pickModel(e.clientX, e.clientY);
      const model = viewer.currentModel;
      if (!hit || !model) return false;
      const face = flatFaceAt(model.mesh, hit.triangle);
      const plane = face && planeOnFace(face.point, face.normal);
      if (!face || !plane) {
        track('curved face');
        setNote(CURVED_FACE_NOTE);
        return true;
      }
      startSketchOn(plane, { face: faceSide(face.normal) });
      return true;
    };
    viewer.pointerDownHook = hook;
    return () => {
      // Only take away our own hook (the sketch tools may have set theirs already).
      if (viewer.pointerDownHook === hook) viewer.pointerDownHook = null;
    };
  }, [viewer, mode.kind]);

  // Fix 1: a tap on a finished sketch's line picks it; a double-click opens it for editing.
  // Only while nothing else uses taps on the view (picking a plane or a face keeps its taps).
  const tapsSketches =
    mode.kind === 'part' || mode.kind === 'kid' || mode.kind === 'item' || mode.kind === 'next';
  useLayoutEffect(() => {
    if (!viewer || !tapsSketches) return;
    const at = (e: MouseEvent, touch: boolean) =>
      doneSketchAt(viewer, live.current.doneSketches, e.clientX, e.clientY, touch);
    const hook = (e: PointerEvent) => {
      if (e.button !== 0) return false;
      const id = at(e, e.pointerType !== 'mouse');
      if (!id) return false;
      track('pick sketch in view');
      setMode({ kind: 'item', id });
      return true;
    };
    const dbl = (e: MouseEvent) => {
      const id = at(e, false);
      if (id) openSketch(id);
    };
    viewer.pointerDownHook = hook;
    viewer.canvas.addEventListener('dblclick', dbl);
    return () => {
      viewer.canvas.removeEventListener('dblclick', dbl);
      if (viewer.pointerDownHook === hook) viewer.pointerDownHook = null;
    };
  }, [viewer, tapsSketches]);

  const tapPart = (tap: Tapped) => {
    const m = live.current.mode;
    if (topo.status !== 'ready' || m.kind !== 'feature' || !isEditFeature(m.draft)) return;
    const r = togglePick(m.draft, tap, topo.topo, topo.sources);
    setNote(r.ok ? null : r.note);
    if (!r.ok) return;
    track(`pick ${'edge' in tap ? 'edge' : 'face'}`);
    setWsMode({ ...m, draft: r.draft });
  };
  const tapPlace = (x: number, y: number) => {
    const m = live.current.mode;
    if (!viewer || m.kind !== 'feature' || !isPlaced(m.draft)) return;
    const d = m.draft;
    const hit = topo.status === 'ready' ? faceAt(viewer, topo.topo, x, y) : null;
    if (d.kind === 'text' && !hit && d.on && 'base' in d.on) {
      // Beside the part: somewhere else on the plane it is on.
      const p = onPlaneAt(viewer, BASE_PLANES[d.on.base], x, y);
      if (!p) return;
      setNote(null);
      setWsMode({ ...m, draft: { ...d, ...textAt(p, unit === 'in' ? 3.175 : 1) } });
      return;
    }
    if (!hit || topo.status !== 'ready') return;
    if (d.kind === 'text') {
      const r = tapText(d, hit.face, hit.p, topo.topo, topo.sources, unit === 'in' ? 3.175 : 1);
      setNote(r.ok ? null : r.note);
      if (!r.ok) return;
      track('place text');
      setWsMode({ ...m, draft: r.draft });
      return;
    }
    if (d.kind === 'hole') {
      const r = tapHole(d, hit.face, hit.p, topo.topo, topo.sources, unit === 'in' ? 3.175 : 1);
      setNote(r.ok ? null : r.note);
      if (!r.ok) return;
      track('place hole');
      setSpot(r.spot);
      if (r.draft !== d) setWsMode({ ...m, draft: r.draft });
    } else if (d.kind === 'circular') {
      const axis = axisOfFace(topo.topo, hit.face, topo.sources);
      setNote(axis ? null : NOT_ROUND_NOTE);
      if (!axis) return;
      track('pick axis');
      setWsMode({ ...m, draft: { ...d, axis } });
    } else if (wantsFace || 'face' in d.plane) {
      const r = mirrorAcross(d, hit.face, topo.topo, topo.sources);
      setNote(r.ok ? null : r.note);
      if (!r.ok) return;
      track('pick mirror face');
      setWantsFace(false);
      setWsMode({ ...m, draft: r.draft });
    }
  };
  /** What a tap here would use, for a hole, a circular pattern or a mirror. */
  const hoverPlace = (x: number, y: number): typeof NOTHING_HOVERED => {
    if (!viewer || topo.status !== 'ready' || !placing) return NOTHING_HOVERED;
    const face = faceAt(viewer, topo.topo, x, y)?.face ?? -1;
    const surf = topo.topo.faces[face]?.surf.t;
    if (placing.kind === 'circular')
      return surf === 'tube' ? { edges: edgesOfFace(topo.topo, face), faces: [] } : NOTHING_HOVERED;
    const wanted =
      placing.kind === 'hole' || placing.kind === 'text' || wantsFace || 'face' in placing.plane;
    return wanted && surf === 'plane' ? { edges: [], faces: [face] } : NOTHING_HOVERED;
  };
  // A tap that came before the engine had the edges ready is kept, not lost.
  const early = useRef<{ x: number; y: number; touch: boolean } | null>(null);
  const picking = useRef<{
    tap: (x: number, y: number, touch: boolean) => void;
    hover: (at: { x: number; y: number } | null) => void;
  } | null>(null);
  picking.current = {
    tap: (x, y, touch) => {
      if (!viewer || !(editing || placing)) return;
      if (topo.status !== 'ready' && (editing || topo.status !== 'failed')) {
        early.current = { x, y, touch };
        return;
      }
      if (!editing || topo.status !== 'ready') return tapPlace(x, y);
      const hit = partAt(viewer, topo.topo, x, y, touch, editing.kind !== 'shell');
      if (hit) tapPart(hit);
    },
    hover: (at) => {
      const hit =
        at && viewer && editing && topo.status === 'ready'
          ? partAt(viewer, topo.topo, at.x, at.y, false, editing.kind !== 'shell')
          : null;
      const next =
        at && placing
          ? hoverPlace(at.x, at.y)
          : !hit || topo.status !== 'ready'
            ? NOTHING_HOVERED
            : 'edge' in hit
              ? { edges: wholeEdge(topo.topo, hit.edge), faces: [] }
              : editing?.kind === 'shell'
                ? {
                    edges: [],
                    faces: topo.topo.faces[hit.face]?.surf.t === 'plane' ? [hit.face] : [],
                  }
                : { edges: edgesOfFace(topo.topo, hit.face), faces: [] };
      setHover((h) =>
        h.edges.join() === next.edges.join() && h.faces.join() === next.faces.join() ? h : next,
      );
    },
  };
  useLayoutEffect(() => {
    if (!viewer || !editId) return;
    early.current = null;
    const off = watchTaps(
      viewer.canvas,
      (x, y, touch) => picking.current?.tap(x, y, touch),
      (at) => picking.current?.hover(at),
    );
    return () => {
      off();
      setHover(NOTHING_HOVERED);
    };
  }, [viewer, editId]);
  // At once (not in a later useEffect): one that is still waiting runs at the start of the next
  // render, with the step as it was before, and would undo a size typed in between.
  useLayoutEffect(() => {
    const e = early.current;
    if (topo.status !== 'ready' || !e) return;
    early.current = null;
    picking.current?.tap(e.x, e.y, e.touch);
  }, [topo]);

  // If this step can't be built and the last good part was made from an older shape, show the
  // part just before this step: edges must be picked on what is really there.
  const viewSnap = useMemo(() => {
    if (!editId || topo.status !== 'ready' || !before) return engine;
    if (!engine.errors.some((e) => e.featureId === editId)) return engine;
    const good = engine.goodTree;
    const at = good ? teenItems(good).findIndex((x) => x.id === editId) : -1;
    const goodBefore = good && (at < 0 ? good : rolledBackTo(good, at));
    return goodBefore && samePart(goodBefore, before) ? engine : { ...engine, model: topo.model };
  }, [engine, topo, before, editId]);

  const picksInfo: PicksInfo | null = editing && {
    status: topo.status === 'ready' || topo.status === 'failed' ? topo.status : 'loading',
    lost: found.filter((f) => !f.ok).length,
    note,
    onClear: () => {
      if (mode.kind !== 'feature') return;
      setNote(null);
      setWsMode({ ...mode, draft: keepPicks(editing, () => false) });
    },
    onDropLost: () => {
      if (mode.kind !== 'feature') return;
      setWsMode({ ...mode, draft: keepPicks(editing, (i) => found[i]?.ok === true) });
    },
  };

  const placeInfo: PlaceInfo = {
    status:
      !placing || topo.status === 'ready' || (before && !hasSolid(before))
        ? 'ready'
        : topo.status === 'failed'
          ? 'failed'
          : 'loading',
    face: holeAt,
    spot,
    onSpot: setSpot,
    copyable: (() => {
      if (mode.kind !== 'feature') return [];
      const i = items.findIndex((x) => x.id === mode.draft.id);
      return copyableBefore(tree, i < 0 ? rollbackOf(tree) : i);
    })(),
    note: placing ? note : null,
    gap: (of, to) => startGap(tree, of, to, unit === 'in' ? 3.175 : 1),
    wantsFace,
    onWantFace: (on) => {
      setNote(null);
      setWantsFace(on);
    },
  };

  // --- Keyboard -----------------------------------------------------------------------

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target;
      if (
        t instanceof HTMLInputElement ||
        t instanceof HTMLTextAreaElement ||
        t instanceof HTMLSelectElement
      )
        return;
      if (t instanceof HTMLElement && t.isContentEditable) return;
      const m = live.current.mode;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === 'z' && !e.shiftKey) editor.undo();
      else if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) editor.redo();
      else if (mod || e.altKey) return;
      else if (e.key === '?') setKeysOpen((o) => !o);
      else if (m.kind === 'sketch') {
        const map: Record<string, Tool> = {
          v: 'select',
          l: 'line',
          r: 'rect',
          c: 'circle',
          a: 'arc',
          p: 'shapes',
          d: 'dim',
          t: 'trim',
          k: 'con',
        };
        if (map[k]) chooseTool(map[k]);
        else if (/^[0-9.]$/.test(e.key) && live.current.tool === 'line' && lenInput.current) {
          // Fix 1: typing a number while drawing a line goes into its length box.
          setLenText(e.key);
          setLenBad(false);
          lenInput.current.focus();
        } else if (e.key === 'Escape') {
          if (
            interaction.current &&
            (interaction.current.preview.placed.length > 0 || interaction.current.pendingDimPoint)
          )
            interaction.current.reset();
          else if (live.current.waiting) setWaiting(null);
          else if (live.current.tool === 'con' && live.current.selection) pickLines(null);
          else chooseTool('select');
        } else if (e.key === 'Enter') finishSketch();
        else if (
          (e.key === 'Delete' || e.key === 'Backspace') &&
          selection &&
          'entity' in selection &&
          !selection.more
        ) {
          const sk = live.current.sketch;
          if (sk) commitSketch(deleteEntities(sk, [selection.entity]));
          setSelection(null);
          setAsk(null);
        } else if (k === 'f') viewer?.fitToModel(sketchesBox(live.current.doneSketches));
        else return;
      } else if (k === 's') setMode({ kind: 'pick' });
      else if (k === 'e') newFeature('extrude');
      else if (k === 'x') newFeature('cut');
      else if (k === 'r') newFeature('revolve');
      else if (k === 'b') newEdit('fillet');
      else if (k === 'c') newEdit('chamfer');
      else if (k === 'l') newEdit('shell');
      else if (k === 'h') newOnPart('hole');
      else if (k === 't') newText();
      else if (k === 'p') newOnPart('pattern');
      else if (k === 'o') newOnPart('circular');
      else if (k === 'm') newOnPart('mirror');
      else if (k === 'f' || k === '0') view('3d');
      else if (k === '1') view('top');
      else if (k === '2') view('front');
      else if (k === '3') view('right');
      else if (e.key === 'Escape') setMode({ kind: 'part' });
      else if (e.key === 'Delete' || e.key === 'Backspace') {
        const id = m.kind === 'item' ? m.id : m.kind === 'feature' && !m.isNew ? m.draft.id : null;
        if (id) askDelete(id);
        else return;
      } else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // --- Test hook ----------------------------------------------------------------------

  useEffect(() => {
    window.__cadabraTeen = {
      snapshot: () => client.snapshot,
      tree: () => editor.tree,
      mode: () => live.current.mode.kind,
      sketchPoint: (x, y) => {
        const sk = live.current.sketch;
        if (!sk || !viewer) return null;
        const p = sk.plane;
        const yv = planeY(p);
        const w = {
          x: p.o[0] + p.x[0] * x + yv[0] * y,
          y: p.o[1] + p.x[1] * x + yv[1] * y,
          z: p.o[2] + p.x[2] * x + yv[2] * y,
        };
        const s = viewer.project(w);
        const r = viewer.canvas.getBoundingClientRect();
        return { x: r.left + s.x, y: r.top + s.y };
      },
      screenPoint: (x, y, z) => {
        if (!viewer) return null;
        const s = viewer.project({ x, y, z });
        const r = viewer.canvas.getBoundingClientRect();
        return { x: r.left + s.x, y: r.top + s.y };
      },
      countModelPixels: () => viewer?.countModelPixels() ?? 0,
      hitsModel: (x, y) => viewer?.pickModel(x, y) != null,
    };
    return () => {
      delete window.__cadabraTeen;
    };
  }, [client, viewer, editor]);

  // --- Screen -------------------------------------------------------------------------

  const failed = new Set(engine.errors.map((e) => e.featureId).filter(Boolean));
  const firstError = engine.errors[0] ?? null;
  const failedItem = firstError ? findItem(work, firstError.featureId) : null;
  const tab = mode.kind === 'sketch' ? 'sketch' : mode.kind === 'check' ? 'check' : 'features';
  const editingId = mode.kind === 'sketch' ? mode.id : null;
  const activeId =
    mode.kind === 'item' || mode.kind === 'confirm'
      ? mode.id
      : mode.kind === 'feature'
        ? mode.draft.id
        : mode.kind === 'next'
          ? mode.sketchId
          : null;

  const draftError =
    mode.kind === 'feature'
      ? (engine.errors.find((e) => e.featureId === mode.draft.id) ?? null)
      : null;
  const featureError = draftError?.message ?? null;
  const draftEmpty =
    mode.kind === 'feature' &&
    ((editing !== null && pickCount(editing) === 0) || nothingPicked(mode.draft) || wantsFace);
  const draftLost = (picksInfo?.lost ?? 0) > 0;
  // Fix-it hints: for the step in the panel, or else for the one the banner is about.
  const inPanel = draftError !== null && firstError?.featureId === draftError.featureId;
  const fixable = inPanel ? (draftEmpty || draftLost ? null : draftError) : firstError;
  const fixState = useFixIts(
    client,
    work,
    engine.status === 'error' ? null : fixable,
    engine.status !== 'ready',
    unit,
    !inPanel,
  );
  /** Keep what is in the panel, before going somewhere else to change something. */
  const keepDraft = () => {
    if (mode.kind !== 'feature' || draftEmpty) return;
    const was = findItem(tree, mode.draft.id);
    if (JSON.stringify(was) !== JSON.stringify(mode.draft) && work !== tree) editor.change(work);
  };
  /** The same, but only when it builds (leaving for something unrelated). */
  const keepWorking = () => {
    if (!draftError && !draftLost) keepDraft();
  };
  /** Kid mode shows the part as it is on screen here, so a step in the panel is kept. */
  const toKid = () => {
    keepWorking();
    onMode('kid');
  };
  const onFix = (fix: Fix) => {
    track(`fix-it ${fix.key}`);
    if (fix.do === 'undo') editor.undo();
    else if (fix.do === 'kid') toKid();
    else if (fix.do === 'sketch') {
      keepDraft();
      openSketch(fix.id);
    } else if (fix.do === 'open') {
      const it = findItem(work, fix.id);
      keepDraft();
      if (it) pickItem(it);
    } else {
      const next = fix.edit(work);
      const it = mode.kind === 'feature' ? findItem(next, mode.draft.id) : null;
      const same = (a: FeatureTree, b: FeatureTree) => JSON.stringify(a) === JSON.stringify(b);
      if (
        mode.kind === 'feature' &&
        it &&
        isFeature(it) &&
        same(replaceItem(next, mode.draft), work)
      ) {
        // Only the step in the panel changes: OK keeps it, Cancel doesn't.
        setNote(null);
        setWsMode({ ...mode, draft: it });
        return;
      }
      keepDraft(); // its own undo step, so undoing the fix doesn't take it away
      editor.change(next);
      if (mode.kind === 'feature') setMode({ kind: 'part' });
    }
  };

  const panel = (() => {
    if (mode.kind === 'sketch' && sketch && status)
      return (
        <SketchPanel
          sketch={sketch}
          status={status}
          ask={ask}
          selection={selection}
          unit={unit}
          note={note}
          where={whereText(sketch)}
          onSet={onSetDim}
          onRemoveDim={(id) => commitSketch(removeDim(sketch, id))}
          onAsk={(a) => {
            setAsk(a);
            setSelection(a.kind === 'entity' ? { entity: a.id } : null);
          }}
          onDelete={() => {
            if (selection && 'entity' in selection)
              commitSketch(deleteEntities(sketch, [selection.entity]));
            setSelection(null);
            setAsk(null);
          }}
          onFinish={finishSketch}
          drawLength={drawLength}
          con={{
            waiting,
            focusAngle,
            tool: tool === 'con',
            onAdd: (t) => {
              const l = selectedLines();
              if (l) constrained(CON_LABELS[t], addCon(sketch, t, l[0], l[1]));
            },
            onPair: (t) => {
              // Pressed again: never mind. Otherwise the Constrain tool waits for the other line.
              const off = waiting === t;
              if (tool !== 'con') chooseTool('con', true);
              setNote(null);
              setWaiting(off ? null : t);
            },
            onAngle: (deg) => {
              const l = selectedLines();
              if (l) constrained('angle', setAngle(sketch, deg, l[0], l[1]));
            },
            onRemove: (id) => {
              track('remove constraint');
              setNote(null);
              commitSketch(removeCon(sketch, id));
            },
            onPick: (c) => {
              if (tool !== 'select') chooseTool('con');
              setFocusAngle(false);
              pickLines(c.e ?? null, c.f);
            },
          }}
        />
      );
    if (mode.kind === 'feature')
      return (
        <FeaturePanel
          key={mode.draft.id}
          tree={work}
          draft={mode.draft}
          isNew={mode.isNew}
          unit={unit}
          error={featureError}
          picks={picksInfo}
          place={placeInfo}
          fixes={
            inPanel &&
            draftError && (
              <FixBox
                error={draftError}
                state={{
                  ...fixState,
                  // This step's own panel is open already.
                  open: fixState.open.filter((f) => f.do !== 'open'),
                }}
                below={false}
                onFix={onFix}
              />
            )
          }
          empty={draftEmpty}
          onChange={(d) => setWsMode({ ...mode, draft: d })}
          onOk={okFeature}
          onCancel={() => setMode({ kind: 'part' })}
          onDelete={mode.isNew ? undefined : () => askDelete(mode.draft.id)}
          onRename={
            mode.isNew
              ? undefined
              : (name) => {
                  const next = renameItem(editor.tree, mode.draft.id, name);
                  editor.change(next);
                  const it = findItem(next, mode.draft.id);
                  if (it) setWsMode({ ...mode, draft: { ...mode.draft, name: it.name } });
                }
          }
          onSuppress={
            mode.isNew
              ? undefined
              : (off) => {
                  track(off ? 'switch off' : 'switch on');
                  editor.change(setSuppressed(editor.tree, mode.draft.id, off));
                  const d = { ...mode.draft };
                  if (off) d.suppressed = true;
                  else delete d.suppressed;
                  setWsMode({ ...mode, draft: d });
                }
          }
        />
      );
    if (mode.kind === 'pick') {
      const canFace = !!engine.model && engine.model.volume > 0;
      return (
        <aside class="side-panel" data-testid="pick-panel">
          <h2>New sketch</h2>
          <p class="muted">Where do you want to draw?</p>
          <div class="plane-btns">
            {PLANE_CHOICES.map((c) => (
              <button
                type="button"
                key={c.plane}
                class="big-choice"
                data-testid={`plane-${c.plane}`}
                onClick={() => startSketchOn(BASE_PLANES[c.plane], { base: c.plane })}
              >
                {PLANE_ICON[c.plane]()}
                <span>
                  <strong>{c.title}</strong>
                  <small>{c.hint}</small>
                </span>
              </button>
            ))}
            <button
              type="button"
              class="big-choice"
              data-testid="plane-face"
              aria-pressed={mode.face === true}
              disabled={!canFace}
              onClick={() => {
                track('pick a face');
                setMode({ kind: 'pick', face: true });
              }}
            >
              <FacePickIcon />
              <span>
                <strong>On a face…</strong>
                <small>{canFace ? 'tap a flat face of the part' : 'make a part first'}</small>
              </span>
            </button>
          </div>
          {note && (
            <p class="panel-note" role="alert">
              {note}
            </p>
          )}
          <div class="panel-foot">
            <button type="button" class="panel-btn" onClick={() => setMode({ kind: 'part' })}>
              Cancel
            </button>
          </div>
        </aside>
      );
    }
    if (mode.kind === 'next') {
      const sk = findSketch(tree, mode.sketchId);
      return (
        <aside class="side-panel" data-testid="next-panel">
          <h2>Next step</h2>
          <p class="muted">What should {sk?.name ?? 'the sketch'} become?</p>
          {SKETCH_FEATURES.map(({ kind: k }) => (
            <button
              type="button"
              key={k}
              class="big-choice"
              data-testid={`next-${k}`}
              onClick={() => newFeature(k, mode.sketchId)}
            >
              <ItemIcon kind={k} size={26} />
              <span>
                <strong>{KIND_TITLE[k]}</strong>
                <small>{KIND_HINT[k]}</small>
              </span>
            </button>
          ))}
          <div class="panel-foot">
            <button type="button" class="panel-btn" onClick={() => setMode({ kind: 'part' })}>
              Not now
            </button>
          </div>
        </aside>
      );
    }
    if (mode.kind === 'item') {
      const it = findItem(tree, mode.id);
      if (!it) return null;
      return (
        <aside class="side-panel" data-testid="item-panel">
          <h2>{it.name}</h2>
          {it.kind === 'sketch' && <p class="muted">Sketch {whereText(it)}</p>}
          <button
            type="button"
            class="panel-btn primary"
            data-testid="edit-sketch"
            onClick={() => openSketch(it.id)}
          >
            Edit sketch
          </button>
          {it.kind === 'sketch' && dependentsOf(tree, it.id).length === 0 && (
            // Fix 1: a finished sketch that nothing is made from yet: what it can become.
            <div class="make-btns" data-testid="item-make">
              <p class="muted">Or make it into:</p>
              {SKETCH_FEATURES.map(({ kind: k }) => (
                <button
                  type="button"
                  key={k}
                  class="big-choice"
                  data-testid={`item-${k}`}
                  onClick={() => newFeature(k, it.id)}
                >
                  <ItemIcon kind={k} size={26} />
                  <span>
                    <strong>{KIND_TITLE[k]}</strong>
                    <small>{KIND_HINT[k]}</small>
                  </span>
                </button>
              ))}
            </div>
          )}
          <label class="field">
            <strong>Name</strong>
            <input
              key={it.id}
              defaultValue={it.name}
              maxLength={30}
              data-testid="item-name"
              onChange={(e) => editor.change(renameItem(editor.tree, it.id, e.currentTarget.value))}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            />
          </label>
          <button
            type="button"
            class="panel-btn danger"
            data-testid="delete-item"
            onClick={() => askDelete(it.id)}
          >
            Delete
          </button>
        </aside>
      );
    }
    if (mode.kind === 'confirm') {
      const it = findItem(tree, mode.id);
      const deps = mode.dependents.map((id) => findItem(tree, id)?.name ?? id);
      return (
        <aside class="side-panel" data-testid="confirm-panel">
          <h2>Delete {it?.name}?</h2>
          <p role="alert">
            {deps.join(', ')} {deps.length === 1 ? 'is' : 'are'} made from {it?.name}. Deleting it
            deletes {deps.length === 1 ? 'that' : 'those'} too.
          </p>
          <div class="panel-foot two">
            <button type="button" class="panel-btn" onClick={() => setMode({ kind: 'part' })}>
              Keep
            </button>
            <button
              type="button"
              class="panel-btn danger"
              data-testid="confirm-delete"
              onClick={() => {
                track('delete with dependents');
                editor.change(deleteItems(editor.tree, [mode.id, ...mode.dependents]));
                setMode({ kind: 'part' });
              }}
            >
              Delete all
            </button>
          </div>
        </aside>
      );
    }
    if (mode.kind === 'check') {
      return (
        <aside class="side-panel" data-testid="check-panel">
          <h2>Check</h2>
          {/* CI fix: Turn part comes before the check's lines. Those lines change while the
              check runs and wrap differently with other fonts (Linux's wraps them to two
              lines in this column), so above the buttons they moved them as they were tapped. */}
          {hasContent(tree) && (
            <section class="turn-part" data-testid="turn-part">
              <h3>Turn part</h3>
              <p class="muted">How it sits on the print bed. The files use this too.</p>
              <TurnControls
                rot={rotOf({ rot: tree.turn }) ?? { x: 0, y: 0, z: 0 }}
                layLabel="Lay it down"
                onTurn={(axis, dir) => {
                  track(`turn part ${axis} ${dir > 0 ? '+' : '−'}`);
                  editor.change(turnTree(editor.tree, (v) => stepRot(v, axis, dir)));
                }}
                onLayDown={() => {
                  track('lay part down');
                  editor.change(turnTree(editor.tree, layDown));
                }}
                onStraighten={() => {
                  track('straighten part');
                  editor.change(turnTree(editor.tree, straighten));
                }}
              />
            </section>
          )}
          {check.status === 'checking' && <p class="muted">Checking…</p>}
          {check.status === 'checking' && hasContent(tree) && (
            // Polish 1c: holds the place of the "Size …" line that comes with the result, so
            // the button below doesn't jump down while the check runs.
            <p class="muted" aria-hidden="true">
              Size …
            </p>
          )}
          {check.status === 'failed' && (
            <p>The check couldn't run. Try again after the next change.</p>
          )}
          {issues && issues.length === 0 && (
            <p class="check-ok" data-testid="check-ok">
              Ready to print · fits {printer.name}
            </p>
          )}
          {issues && issues.length > 0 && (
            <ul class="check-list">
              {issues.map((i) => (
                <li key={i.kind}>{i.message}</li>
              ))}
            </ul>
          )}
          {check.status === 'done' && !check.analysis.empty && (
            <p class="muted" data-testid="check-size">
              Size {formatLength(check.analysis.size.x, unit, 'teen')} ×{' '}
              {formatLength(check.analysis.size.y, unit, 'teen')} ×{' '}
              {formatLength(check.analysis.size.z, unit, 'teen')}
            </p>
          )}
          <button type="button" class="panel-btn primary" onClick={() => setPrintOpen(true)}>
            Export for printing
          </button>
        </aside>
      );
    }
    if (mode.kind === 'kid' && tree.features.length > 0)
      return <KidShapesPanel features={tree.features} onKid={toKid} />;
    // Part mode: a short guide.
    return (
      <aside class="side-panel" data-testid="part-panel">
        <h2>{items.length === 0 ? 'Start a part' : 'Part'}</h2>
        {items.length === 0 ? (
          <p class="muted">
            Press <strong>Sketch</strong>, pick a plane, and draw. Then type the sizes and press{' '}
            <strong>Extrude</strong>.
          </p>
        ) : (
          <p class="muted">
            Pick a sketch or feature in the tree to change it. Everything after it rebuilds.
          </p>
        )}
        {note && (
          <p class="panel-note" role="alert">
            {note}
          </p>
        )}
        <button type="button" class="panel-btn" onClick={() => setKeysOpen(true)}>
          <KeysIcon size={20} /> Keyboard shortcuts
        </button>
      </aside>
    );
  })();

  const placeChip =
    placing?.kind === 'hole'
      ? placing.at.length === 0
        ? 'Tap a flat face where the hole goes'
        : 'Tap the face for one more hole'
      : placing?.kind === 'text'
        ? placing.on
          ? 'Tap somewhere else to move the text'
          : 'Tap a flat face where the text goes'
        : wantsFace
          ? 'Tap a flat face to mirror across'
          : placing?.kind === 'circular' && !placing.axis.s?.length
            ? 'Tap a round side to turn around it'
            : null;

  const saveText =
    ed.saveStatus === 'failed'
      ? 'Not saved yet… trying again'
      : ed.saveStatus === 'saving'
        ? 'Saving…'
        : '✓ Saved';

  return (
    <main class="teen-ws" data-testid="teen-workspace">
      <header class="tw-top">
        <button type="button" class="tw-brand" aria-label="Home" onClick={goHome}>
          <CubeLogo />
          <span data-testid="app-name">Cadabra Teen</span>
        </button>
        <input
          class="tw-name"
          aria-label="Part name"
          maxLength={40}
          defaultValue={ed.project.name}
          onInput={(e) => editor.rename(e.currentTarget.value)}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
        <ProblemButton class="problem-teen" />
        <span
          class={`tw-saved ${ed.saveStatus}`}
          role="status"
          data-testid={ed.saveStatus === 'failed' ? 'save-note' : 'saved'}
        >
          {saveText}
        </span>
        <div class="tw-undo">
          <button
            type="button"
            aria-label="Undo"
            disabled={!ed.canUndo}
            onClick={() => editor.undo()}
          >
            <UndoIcon size={22} />
          </button>
          <button
            type="button"
            aria-label="Redo"
            disabled={!ed.canRedo}
            onClick={() => editor.redo()}
          >
            <RedoIcon size={22} />
          </button>
        </div>
        <div class="tw-toggle" role="group" aria-label="Mode">
          <button type="button" aria-pressed={false} onClick={toKid}>
            Kid
          </button>
          <button type="button" aria-pressed={true}>
            Teen
          </button>
        </div>
        <div class="tw-toggle" role="group" aria-label="Units">
          <button type="button" aria-pressed={unit === 'mm'} onClick={() => onUnit('mm')}>
            mm
          </button>
          <button type="button" aria-pressed={unit === 'in'} onClick={() => onUnit('in')}>
            in
          </button>
        </div>
        <button
          type="button"
          class="tw-export"
          data-testid="print-button"
          onClick={() => {
            track('open export');
            setPrintOpen(true);
          }}
        >
          Export
        </button>
      </header>

      <nav class="tw-tabs" aria-label="Tabs">
        <button
          type="button"
          aria-pressed={tab === 'features'}
          onClick={() => (mode.kind === 'sketch' ? finishSketch() : setMode({ kind: 'part' }))}
        >
          Features
        </button>
        <button
          type="button"
          aria-pressed={tab === 'sketch'}
          onClick={() => mode.kind !== 'sketch' && setMode({ kind: 'pick' })}
        >
          Sketch
        </button>
        <button
          type="button"
          aria-pressed={tab === 'check'}
          onClick={() => {
            if (mode.kind === 'sketch') finishSketch();
            setMode({ kind: 'check' });
          }}
        >
          Check
        </button>
        <span class="tw-tabs-end">
          <button type="button" title="Fit view (F)" onClick={() => view('3d')}>
            <FitIcon size={20} />
            <span>Fit</span>
          </button>
          <button
            type="button"
            title="Keyboard shortcuts (?)"
            data-testid="shortcuts"
            onClick={() => setKeysOpen(true)}
          >
            <KeysIcon size={20} />
            <span>Shortcuts</span>
          </button>
        </span>
      </nav>

      <div class="tw-toolrow">
        <div class="tw-tools" role="toolbar" aria-label="Tools">
          {mode.kind === 'sketch' ? (
            <>
              {SKETCH_TOOLS.map((t) => (
                <button
                  type="button"
                  key={t.tool}
                  class="tool"
                  aria-pressed={tool === t.tool}
                  title={`${t.label} (${t.key})`}
                  data-testid={`tool-${t.tool}`}
                  onClick={() => chooseTool(t.tool)}
                >
                  {t.icon}
                  <span>{t.label}</span>
                </button>
              ))}
              <span class="tool-sep" />
              <button
                type="button"
                class="tool"
                aria-pressed={tool === 'dim'}
                title="Dimension (D)"
                data-testid="tool-dim"
                onClick={() => chooseTool('dim')}
              >
                <DimIcon />
                <span>Dimension</span>
                <small>set a size</small>
              </button>
              <button
                type="button"
                class="tool"
                aria-pressed={tool === 'trim'}
                title="Trim (T)"
                data-testid="tool-trim"
                onClick={() => chooseTool('trim')}
              >
                <TrimIcon />
                <span>Trim</span>
                <small>cut off extra</small>
              </button>
              <button
                type="button"
                class="tool"
                aria-pressed={tool === 'con'}
                title="Constrain (K)"
                data-testid="tool-con"
                onClick={() => chooseTool('con')}
              >
                <ConstrainIcon />
                <span>Constrain</span>
                <small>keep lines true</small>
              </button>
              <button
                type="button"
                class="finish-btn"
                data-testid="finish-sketch"
                onClick={finishSketch}
              >
                Finish sketch
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                class="tool wide"
                title="New sketch (S)"
                data-testid="tool-sketch"
                aria-pressed={mode.kind === 'pick'}
                onClick={() => setMode({ kind: 'pick' })}
              >
                <SketchIcon />
                <span>Sketch</span>
                <small>draw on a plane</small>
              </button>
              {SKETCH_FEATURES.map(({ kind: k, key }) => (
                <button
                  type="button"
                  key={k}
                  class="tool wide"
                  title={`${KIND_TITLE[k]} (${key})`}
                  data-testid={`tool-${k}`}
                  aria-pressed={mode.kind === 'feature' && mode.isNew && mode.draft.kind === k}
                  onClick={() => newFeature(k)}
                >
                  <ItemIcon kind={k} size={26} />
                  <span>{KIND_TITLE[k]}</span>
                  <small>{KIND_HINT[k]}</small>
                </button>
              ))}
              <span class="tool-sep" />
              <button
                type="button"
                class="tool wide"
                title="Hole (H)"
                data-testid="tool-hole"
                aria-pressed={mode.kind === 'feature' && mode.isNew && mode.draft.kind === 'hole'}
                onClick={() => newOnPart('hole')}
              >
                <ItemIcon kind="hole" size={26} />
                <span>Hole</span>
                <small>{KIND_HINT.hole}</small>
              </button>
              {EDIT_FEATURES.map(({ kind: k, key }) => (
                <button
                  type="button"
                  key={k}
                  class="tool wide"
                  title={`${KIND_TITLE[k]} (${key})`}
                  data-testid={`tool-${k}`}
                  aria-pressed={mode.kind === 'feature' && mode.isNew && mode.draft.kind === k}
                  onClick={() => newEdit(k)}
                >
                  <ItemIcon kind={k} size={26} />
                  <span>{KIND_TITLE[k]}</span>
                  <small>{KIND_HINT[k]}</small>
                </button>
              ))}
              <span class="tool-sep" />
              {COPY_FEATURES.map(({ kind: k, key, label }) => (
                <button
                  type="button"
                  key={k}
                  class="tool wide"
                  title={`${KIND_TITLE[k]} (${key})`}
                  data-testid={`tool-${k}`}
                  aria-pressed={mode.kind === 'feature' && mode.isNew && mode.draft.kind === k}
                  onClick={() => newOnPart(k)}
                >
                  <ItemIcon kind={k} size={26} />
                  <span>{label}</span>
                  <small>{KIND_HINT[k]}</small>
                </button>
              ))}
              {mode.kind === 'check' && (
                <button type="button" class="finish-btn blue" onClick={() => setPrintOpen(true)}>
                  <ExportIcon /> Export
                </button>
              )}
            </>
          )}
        </div>
        {mode.kind !== 'sketch' && (
          <div class="tw-tools tw-words" role="toolbar" aria-label="Lettering">
            <button
              type="button"
              class="tool wide"
              title="Text (T)"
              data-testid="tool-text"
              aria-pressed={mode.kind === 'feature' && mode.isNew && mode.draft.kind === 'text'}
              onClick={newText}
            >
              <ItemIcon kind="text" size={26} />
              <span>Text</span>
              <small>{KIND_HINT.text}</small>
            </button>
          </div>
        )}
      </div>

      <div class="tw-body">
        <TreePanel
          tree={work}
          activeId={activeId}
          editingId={editingId}
          failed={failed}
          kidActive={mode.kind === 'kid'}
          onKid={() => {
            if (mode.kind === 'sketch') finishSketch();
            keepWorking();
            setMode({ kind: 'kid' });
          }}
          onPick={pickItem}
          onOpen={openItem}
          onRollback={(k, key) => {
            track('rollback');
            editor.change(setRollback(editor.tree, k), key);
          }}
        />

        <div class="tw-stage">
          <ModelView
            snapshot={viewSnap}
            unit={unit}
            onRetry={() => client.retry()}
            onViewer={setViewer}
            theme="teen"
          />
          {viewer && sketch && status && sketchIt && (
            <SketchOverlay
              viewer={viewer}
              sketch={sketch}
              status={status}
              tool={tool}
              selection={selection}
              preview={sketchIt.preview}
              pendingPoint={sketchIt.pendingDimPoint}
              shapeKind={shapeKind}
              unit={unit}
              onAsk={(a) => {
                // A size tag sits on its line: with the Constrain tool a tap there picks the line.
                if (tool === 'con' && a.kind === 'entity') {
                  if (sketch.entities.some((x) => x.id === a.id && x.t === 'line'))
                    pickLine.current(a.id);
                  return;
                }
                if (tool === 'con') chooseTool('select');
                setAsk(a);
                setSelection(a.kind === 'entity' ? { entity: a.id } : null);
              }}
              tags={tags}
              typed={chainOn ? typedMm : null}
              onCon={(id) => {
                const c = sketch.cons.find((x) => x.id === id);
                if (!c?.e) return;
                if (tool !== 'select') chooseTool('con');
                setFocusAngle(true);
                pickLines(c.e, c.f);
              }}
            />
          )}
          {viewer && doneSketches.length > 0 && (
            <DoneSketches viewer={viewer} sketches={doneSketches} activeId={activeId} />
          )}
          {viewer && editing && topo.status === 'ready' && (
            <PickOverlay
              viewer={viewer}
              topo={topo.topo}
              edges={editing.kind === 'shell' ? [] : pickedNow}
              faces={editing.kind === 'shell' ? pickedNow : []}
              hover={hover}
            />
          )}
          {viewer && placing?.kind === 'text' && topo.status !== 'ready' && (
            <PlaceOverlay
              viewer={viewer}
              draft={placing}
              plane={textOn?.plane ?? null}
              spot={null}
              bounds={null}
              unit={unit}
            />
          )}
          {viewer && placing && topo.status === 'ready' && (
            <>
              <PickOverlay
                viewer={viewer}
                topo={topo.topo}
                edges={[]}
                outline={placing.kind === 'text'}
                faces={placeFace !== null ? [placeFace] : mirrorFace !== null ? [mirrorFace] : []}
                hover={hover}
              />
              <PlaceOverlay
                viewer={viewer}
                draft={placing}
                plane={holeAt?.plane ?? textOn?.plane ?? null}
                spot={spot}
                bounds={topo.model.bounds}
                unit={unit}
              />
            </>
          )}
          {viewer && mode.kind === 'pick' && !mode.face && (
            <PlanesOverlay viewer={viewer} unit={unit} />
          )}

          {sketch && status && sketch.entities.length > 0 && (
            <p
              class={`size-pill ${status.missing === 0 ? 'ok' : ''}`}
              data-testid="missing-pill"
              role="status"
            >
              <span class="dot" aria-hidden="true" />
              {status.missing === 0 ? (
                <strong>Fully sized</strong>
              ) : (
                <>
                  <strong>
                    {status.missing} size{status.missing === 1 ? '' : 's'} missing
                  </strong>
                  {status.hint && <span> · {status.hint}</span>}
                </>
              )}
            </p>
          )}

          {firstError &&
            engine.status !== 'error' &&
            !(mode.kind === 'feature' && mode.draft.id === firstError.featureId) && (
              <div class="fail-banner" role="alert" data-testid="fail-banner">
                <strong>
                  {failedItem ? `${failedItem.name} can't be built` : "This part can't be built"}
                </strong>
                <span>{firstError.message}</span>
                <span class="muted">
                  {engine.model ? 'Showing the last part that worked.' : ''}
                </span>
                {failedItem && failedItem.kind !== 'sketch' && mode.kind !== 'feature' && (
                  <button
                    type="button"
                    class="panel-btn"
                    data-testid="fail-edit"
                    onClick={() => pickItem(failedItem)}
                  >
                    {firstError.code === 'teen-lost' || firstError.code === 'teen-picks'
                      ? againLabel(failedItem)
                      : `Edit ${failedItem.name}`}
                  </button>
                )}
                <FixBox
                  error={firstError}
                  state={{
                    ...fixState,
                    // "Edit …" above does the same, unless another step's panel is in the way.
                    open: fixState.open.filter((f) => f.do !== 'open' || mode.kind === 'feature'),
                  }}
                  below
                  onFix={onFix}
                />
              </div>
            )}

          {noteShown && (
            <p class="fail-banner info" role="alert" data-testid="ws-notice">
              {noteShown}
              <button type="button" class="panel-btn" onClick={() => setNoteShown(null)}>
                OK
              </button>
            </p>
          )}

          <div class="view-btns" role="group" aria-label="Views">
            <button type="button" onClick={() => view('top')} title="Top (1)">
              Top
            </button>
            <button type="button" onClick={() => view('front')} title="Front (2)">
              Front
            </button>
            <button type="button" onClick={() => view('right')} title="Right (3)">
              Right
            </button>
            <button type="button" onClick={() => view('3d')} title="3D (0)">
              3D
            </button>
          </div>

          <div class="tw-zoom">
            <button type="button" aria-label="Zoom in" onClick={() => viewer?.zoom(0.8)}>
              <PlusIcon size={22} />
            </button>
            <button type="button" aria-label="Zoom out" onClick={() => viewer?.zoom(1.25)}>
              <MinusIcon size={22} />
            </button>
          </div>

          {sketch && tool === 'shapes' && (
            <div
              class="shape-bar"
              role="group"
              aria-label="Ready-made shapes"
              data-testid="shape-bar"
            >
              {PREMADE_KINDS.map((k) => (
                <button
                  type="button"
                  key={k}
                  aria-pressed={shapeKind === k}
                  aria-label={PREMADE_LABELS[k]}
                  title={PREMADE_LABELS[k]}
                  data-testid={`shape-${k}`}
                  onClick={() => {
                    track(`shape ${k}`);
                    setShapeKind(k);
                    interaction.current?.reset();
                  }}
                >
                  <ShapeIcon kind={k} size={26} />
                  <span>{PREMADE_LABELS[k]}</span>
                </button>
              ))}
              <p class="shape-hint">Tap to place it, or press and drag to size it.</p>
            </div>
          )}

          {sketch && (
            <p class={`where-chip ${tool === 'con' ? 'face' : ''}`} data-testid="where-chip">
              {tool !== 'con'
                ? `Sketching ${whereText(sketch)}`
                : waiting
                  ? `${CON_LABELS[waiting]}: tap the other line`
                  : 'Constrain: tap one line, or two'}
            </p>
          )}
          {mode.kind === 'pick' && (
            <p class={`where-chip ${mode.face ? 'face' : ''}`} data-testid="pick-chip">
              {mode.face
                ? 'Tap a flat face of the part'
                : 'Pick Top, Front or Right on the right, or tap a flat face of the part'}
            </p>
          )}
          {isFeatureMode(mode) && (
            <p
              class={`where-chip ${editing || placeChip ? 'face' : ''}`}
              data-testid="feature-chip"
            >
              {editing
                ? PICK_CHIP[editing.kind]
                : (placeChip ?? `${KIND_TITLE[mode.draft.kind]}: ${KIND_HINT[mode.draft.kind]}`)}
            </p>
          )}
        </div>

        {panel}
      </div>

      {keysOpen && (
        <div
          class="keys-sheet"
          role="dialog"
          aria-label="Keyboard shortcuts"
          data-testid="keys-sheet"
        >
          <div class="keys-card">
            <h2>Keyboard shortcuts</h2>
            <table>
              <tbody>
                {SHORTCUTS.map(([k, what]) => (
                  <tr key={k}>
                    <th>{k}</th>
                    <td>{what}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p class="muted">
              Mouse: left-drag turns the view, right-drag moves it, the wheel zooms.
            </p>
            <button type="button" class="panel-btn primary" onClick={() => setKeysOpen(false)}>
              Close
            </button>
          </div>
        </div>
      )}

      {printOpen && (
        <PrintSheet
          client={client}
          tree={tree}
          buildName={ed.project.name}
          printer={printer}
          unit={unit}
          check={check}
          onShow={(id) => {
            setPrintOpen(false);
            const it = findItem(tree, id);
            if (it) pickItem(it);
          }}
          onClose={() => setPrintOpen(false)}
        />
      )}
    </main>
  );
}

/** Are these two built from the same shapes and steps? */
const samePart = (a: FeatureTree, b: FeatureTree): boolean =>
  JSON.stringify([a.features, activeItems(a)]) === JSON.stringify([b.features, activeItems(b)]);

function isFeatureMode(m: WsMode): m is { kind: 'feature'; draft: TeenFeature; isNew: boolean } {
  return m.kind === 'feature';
}
