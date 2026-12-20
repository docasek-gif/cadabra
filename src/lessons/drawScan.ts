// One-time look at the builds already on this device: if any has a drawn shape, Draw stays
// open (nobody who used Draw in Milestone 6 loses it when lessons arrive).
import { getProject, listProjects } from '../project/projectDb';
import { readUsedDraw, writeUsedDraw } from './drawUnlock';

export async function scanForDrawnShapes(): Promise<void> {
  if (readUsedDraw() !== null) return; // already known
  try {
    for (const s of await listProjects()) {
      const p = await getProject(s.id);
      if (p?.tree.features.some((f) => f.kind === 'outline')) {
        writeUsedDraw(true);
        return;
      }
    }
    writeUsedDraw(false);
  } catch {
    // Couldn't look (storage problem): try again next time.
  }
}
