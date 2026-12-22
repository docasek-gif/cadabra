// STEP files (Milestone 10): the exact shape, for real CAD programs such as Fusion, Solid Edge
// and SolidWorks. Unlike STL and 3MF there are no triangles in it: a round hole stays a true
// circle. Millimeters; one part with the build's name.
import { getOC, type Shape3D } from 'replicad';
import { isMarked, labelStep, NAME_MARK } from '../print/stepText';
import type { BedVolume } from '../print/mesh';

/** "AP214", the kind of STEP file nearly every CAD program has read for twenty years. */
const AP214 = 4;
const FILE = 'cadabra-export.step';

/**
 * The same place as in the STL and 3MF: lowest point at z = 0, middle of its box in the middle
 * of the printer's plate. Frees `shape`.
 */
export function shapeOnBed(shape: Shape3D, bed: BedVolume): Shape3D {
  const box = shape.boundingBox;
  const [min, max] = box.bounds;
  box.delete();
  return shape.translate(
    bed.x / 2 - (min[0] + max[0]) / 2,
    bed.y / 2 - (min[1] + max[1]) / 2,
    -min[2],
  );
}

/** Throws when the kernel can't write it. Does not free `shape`. */
export function writeStep(shape: Shape3D, title: string): Uint8Array {
  const oc = getOC();
  const writer = new oc.STEPControl_Writer();
  const progress = new oc.Message_ProgressRange();
  try {
    // These settings exist once a writer has been made; the kernel reads them on Transfer.
    const set = oc.Interface_Static;
    set.SetCVal('xstep.cascade.unit', 'MM');
    set.SetCVal('write.step.unit', 'MM');
    set.SetIVal('write.step.schema', AP214);
    set.SetIVal('write.surfacecurve.mode', 1);
    set.SetIVal('write.precision.mode', 0);
    set.SetIVal('write.step.assembly', 0); // separate pieces (letters) stay one part
    set.SetCVal('write.step.product.name', NAME_MARK);
    writer.Model(true); // a fresh file with these settings
    const done = oc.IFSelect_ReturnStatus.IFSelect_RetDone;
    const asIs = oc.STEPControl_StepModelType.STEPControl_AsIs;
    if (writer.Transfer(shape.wrapped, asIs, true, progress) !== done)
      throw new Error('STEP: the shape could not be translated');
    if (writer.Write(FILE) !== done) throw new Error('STEP: the file could not be written');
    const raw = oc.FS.readFile(`/${FILE}`) as Uint8Array;
    const text = new TextDecoder().decode(raw);
    if (!isMarked(text) || !text.trimEnd().endsWith('END-ISO-10303-21;'))
      throw new Error('STEP: the file is not complete');
    return new TextEncoder().encode(labelStep(text, title));
  } finally {
    try {
      oc.FS.unlink(`/${FILE}`);
    } catch {
      // It was never written.
    }
    progress.delete();
    writer.delete();
  }
}
