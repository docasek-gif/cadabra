// The print screen: the model on the printer's plate, the printability check, and
// big buttons to save the file for a slicer. Warnings never block saving (a grown-up
// can still print anyway); an empty build has nothing to save.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { EngineClient } from '../engine/client';
import type { ExportFormat } from '../engine/printCore';
import { track } from '../log/breadcrumbs';
import { downloadBlob } from '../project/fileIO';
import { printFileName } from '../print/formats';
import type { TriMesh } from '../print/mesh';
import type { PrinterPreset } from '../print/presets';
import { checkPrintable, type PrintAnalysis, type PrintIssue } from '../print/rules';
import type { FeatureTree } from '../model/featureTree';
import { formatLength } from '../model/units';
import type { Unit } from '../state/settings';
import { CheckCircleIcon, CloseIcon, DownloadIcon, EyeIcon, WarnIcon } from '../components/Icons';

export type PrintCheck =
  | { status: 'checking' }
  | { status: 'failed' }
  | { status: 'done'; analysis: PrintAnalysis; preview: TriMesh | null };

interface Props {
  client: EngineClient;
  tree: FeatureTree;
  buildName: string;
  printer: PrinterPreset;
  unit: Unit;
  check: PrintCheck;
  /** Kid mode: the build is turned for printing by Cadabra Teen's "Turn part". */
  turnedInTeen?: boolean;
  onShow: (featureId: string) => void;
  onClose: () => void;
}

const MIME: Record<ExportFormat, string> = {
  stl: 'model/stl',
  '3mf': 'model/3mf',
  step: 'model/step',
};

/** The model seen from above on the plate. */
function PlatePreview({ printer, preview }: { printer: PrinterPreset; preview: TriMesh | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    const px = c.width;
    const bx = printer.volume.x;
    const by = printer.volume.y;
    // Leave room: a model that is too big hangs over the edge of the plate.
    let half = Math.max(bx, by) / 2;
    const v = preview?.vertices;
    if (v) {
      for (let i = 0; i < v.length; i += 3) {
        half = Math.max(half, Math.abs(v[i]! - bx / 2), Math.abs(v[i + 1]! - by / 2));
      }
    }
    const scale = px / (half * 2 * 1.08);
    const sx = (x: number) => px / 2 + (x - bx / 2) * scale;
    const sy = (y: number) => px / 2 - (y - by / 2) * scale;
    ctx.clearRect(0, 0, px, px);
    // The plate.
    ctx.fillStyle = '#dbe8fb';
    ctx.beginPath();
    ctx.roundRect(sx(0), sy(by), bx * scale, by * scale, 14);
    ctx.fill();
    ctx.strokeStyle = '#c3d6f3';
    ctx.lineWidth = 1;
    for (let g = 32; g < bx; g += 32) {
      ctx.beginPath();
      ctx.moveTo(sx(g), sy(0));
      ctx.lineTo(sx(g), sy(by));
      ctx.stroke();
    }
    for (let g = 32; g < by; g += 32) {
      ctx.beginPath();
      ctx.moveTo(sx(0), sy(g));
      ctx.lineTo(sx(bx), sy(g));
      ctx.stroke();
    }
    // The model seen from above: only the faces that look up, lowest first, and the
    // higher they are the lighter they are, so a cup's hollow shows.
    if (preview && v) {
      const t = preview.triangles;
      const ups: { i: number; z: number }[] = [];
      let maxZ = 0;
      for (let i = 0; i < t.length; i += 3) {
        const a = t[i]! * 3,
          b = t[i + 1]! * 3,
          d = t[i + 2]! * 3;
        const nz =
          (v[b]! - v[a]!) * (v[d + 1]! - v[a + 1]!) - (v[b + 1]! - v[a + 1]!) * (v[d]! - v[a]!);
        if (nz <= 0) continue;
        const z = (v[a + 2]! + v[b + 2]! + v[d + 2]!) / 3;
        maxZ = Math.max(maxZ, z);
        ups.push({ i, z });
      }
      ups.sort((p, q) => p.z - q.z);
      ctx.lineWidth = 0.6;
      for (const { i, z } of ups) {
        const a = t[i]! * 3,
          b = t[i + 1]! * 3,
          d = t[i + 2]! * 3;
        const color = `hsl(156 52% ${34 + 24 * (maxZ > 0 ? z / maxZ : 1)}%)`;
        ctx.fillStyle = color;
        ctx.strokeStyle = color;
        ctx.beginPath();
        ctx.moveTo(sx(v[a]!), sy(v[a + 1]!));
        ctx.lineTo(sx(v[b]!), sy(v[b + 1]!));
        ctx.lineTo(sx(v[d]!), sy(v[d + 1]!));
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }
  }, [printer, preview]);
  return (
    <canvas
      ref={ref}
      class="plate-canvas"
      width={440}
      height={440}
      role="img"
      aria-label={`Your build on the ${printer.name} plate, seen from above`}
      data-testid="plate-preview"
    />
  );
}

export function PrintSheet({
  client,
  tree,
  buildName,
  printer,
  unit,
  check,
  turnedInTeen = false,
  onShow,
  onClose,
}: Props) {
  const [saving, setSaving] = useState<ExportFormat | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const analysis = check.status === 'done' ? check.analysis : null;
  const issues: PrintIssue[] = analysis ? checkPrintable(analysis, printer) : [];
  const empty = analysis?.empty ?? tree.features.length === 0;
  const volume = printer.volume;
  const fmt = (mm: number) => formatLength(mm, unit, 'kid');

  const save = async (format: ExportFormat) => {
    if (saving) return;
    track(`print: save ${format}`);
    setSaving(format);
    setProblem(null);
    setSaved(null);
    try {
      const r = await client.exportFile(tree, volume, format, buildName);
      if (r.ok) {
        const name = printFileName(buildName, format);
        // Copy into a plain ArrayBuffer-backed array so the Blob always accepts it.
        downloadBlob(new Blob([new Uint8Array(r.bytes)], { type: MIME[format] }), name);
        setSaved(name);
      } else if (r.empty) {
        setProblem('Nothing to print yet. Add a shape!');
      } else {
        setProblem(r.errors[0]?.message ?? "The file couldn't be made. Try again.");
      }
    } catch {
      // The engine already wrote the technical detail to the local log.
      setProblem("The file couldn't be made. Try again.");
    } finally {
      setSaving(null);
    }
  };

  return (
    <div
      class="overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Print"
      data-testid="print-sheet"
    >
      <div class="panel print-panel">
        <button type="button" class="icon-btn close" aria-label="Close" onClick={onClose}>
          <CloseIcon />
        </button>
        <h2>Print</h2>
        <div class="print-body">
          <div class="plate-col">
            <PlatePreview
              printer={printer}
              preview={check.status === 'done' ? check.preview : null}
            />
            <p class="plate-caption" data-testid="plate-caption">
              {printer.name} plate · {fmt(volume.x)} × {fmt(volume.y)} × {fmt(volume.z)}
              {analysis && !analysis.empty && (
                <>
                  <br />
                  Your build: {fmt(analysis.size.x)} × {fmt(analysis.size.y)} ×{' '}
                  {fmt(analysis.size.z)}
                  {turnedInTeen && (
                    <>
                      <br />
                      <span data-testid="turned-note">Turned for printing in Cadabra Teen</span>
                    </>
                  )}
                </>
              )}
            </p>
          </div>

          <div class="print-side">
            {check.status === 'checking' && (
              <p class="print-status" data-testid="print-checking">
                Checking…
              </p>
            )}
            {check.status === 'failed' && (
              <p class="print-status warn" data-testid="print-failed" role="status">
                <WarnIcon /> <span>I couldn't check your build. You can still save it.</span>
              </p>
            )}
            {analysis && !empty && issues.length === 0 && (
              <p class="print-status ok" data-testid="print-ready" role="status">
                <CheckCircleIcon />
                <span>
                  <strong>Ready to print</strong>
                  <br />
                  Fits {printer.name} · flat on the bed
                </span>
              </p>
            )}
            {issues.map((issue) => (
              <div
                class="print-issue"
                data-testid="print-issue"
                data-kind={issue.kind}
                key={issue.kind}
              >
                <WarnIcon />
                <span>{issue.message}</span>
                {issue.featureId && (
                  <button
                    type="button"
                    class="show-btn"
                    aria-label="Show me"
                    onClick={() => {
                      track(`print: show ${issue.kind}`);
                      onShow(issue.featureId);
                    }}
                  >
                    <EyeIcon />
                  </button>
                )}
              </div>
            ))}
            {issues.some((i) => i.kind !== 'empty') && (
              <p class="hint">A grown-up can still print it.</p>
            )}

            <div class="save-row">
              <button
                type="button"
                class="big-btn"
                data-testid="save-stl"
                disabled={empty || saving !== null}
                onClick={() => void save('stl')}
              >
                <DownloadIcon /> {saving === 'stl' ? 'Making…' : 'Save STL'}
              </button>
              <button
                type="button"
                class="big-btn"
                data-testid="save-3mf"
                disabled={empty || saving !== null}
                onClick={() => void save('3mf')}
              >
                <DownloadIcon /> {saving === '3mf' ? 'Making…' : 'Save 3MF'}
              </button>
              <button
                type="button"
                class="big-btn cad-btn"
                data-testid="save-step"
                disabled={empty || saving !== null}
                onClick={() => void save('step')}
              >
                <DownloadIcon />
                <span>
                  {saving === 'step' ? 'Making…' : 'Save STEP'}
                  <small>for other CAD apps, like Fusion</small>
                </span>
              </button>
            </div>
            {saved && (
              <p class="print-saved" data-testid="print-saved" role="status">
                Saved {saved}
              </p>
            )}
            {problem && (
              <p class="print-status warn" data-testid="print-problem" role="alert">
                <WarnIcon /> <span>{problem}</span>
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
