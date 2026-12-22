// The shapes made in kid mode, as the teen screen shows them: what they are, how they fit into
// the build order, and the way to change them. They can't be edited here.
import { ShapePicture } from '../components/Icons';
import { PALETTE, colorIdOf } from '../model/colors';
import type { Feature } from '../model/featureTree';
import { shapeName } from '../workspace/actions';

export function KidShapesPanel({ features, onKid }: { features: Feature[]; onKid: () => void }) {
  const holes = features.some((f) => f.mode === 'hole');
  const solids = features.some((f) => f.mode === 'solid');
  return (
    <aside class="side-panel" data-testid="kid-panel">
      <h2>Shapes from kid mode</h2>
      <p class="muted">
        {solids && 'The solid ones are joined first, and your steps build on them. '}
        {holes && 'The holes cut last, through everything.'}
      </p>
      <ul class="kid-list">
        {features.map((f) => (
          <li key={f.id}>
            <ShapePicture
              kind={f.kind}
              color={
                f.mode === 'hole'
                  ? '#9fb7e6'
                  : (PALETTE.find((c) => c.id === colorIdOf(f))?.hex ?? '#3cc48d')
              }
              size={26}
            />
            <span>{shapeName(f)}</span>
            {f.mode === 'hole' && <small>hole</small>}
          </li>
        ))}
      </ul>
      <button type="button" class="panel-btn primary" data-testid="kid-edit" onClick={onKid}>
        Edit in kid mode
      </button>
    </aside>
  );
}
