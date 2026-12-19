// Starts the real kernel and the letters font inside Node (for engine tests).
import opencascade from 'replicad-opencascadejs';
import { setOC } from 'replicad';
import fontData from '../../src/assets/fonts/Fredoka-Bold.ttf?inline';
import { installFont } from '../../src/engine/font';

export async function startEngineForTests(): Promise<void> {
  setOC(await opencascade());
  // `?inline` gives the file as a data: address, which Node can fetch without file access.
  await installFont(await (await fetch(fontData)).arrayBuffer());
}
