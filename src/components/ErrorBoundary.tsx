// If a screen's code breaks, this shows instead of a blank page, with the same report
// button and a way back to the home screen.
import { Component, type ComponentChildren } from 'preact';
import { recordError } from '../log/errorLog';
import { noteClosed } from '../project/session';
import { ProblemIcon } from './ProblemButton';
import { openProblem } from './problemState';

export class ErrorBoundary extends Component<{ children: ComponentChildren }, { broke: boolean }> {
  state = { broke: false };

  static getDerivedStateFromError() {
    return { broke: true };
  }

  componentDidCatch(error: unknown) {
    void recordError('error', error);
  }

  render() {
    if (!this.state.broke) return this.props.children;
    return (
      <main class="broken" data-testid="broken-screen">
        <span class="problem-face">
          <ProblemIcon size={56} />
        </span>
        <h1>Something went wrong</h1>
        <p>Tell a grown-up something broke.</p>
        <button
          type="button"
          class="problem-save"
          data-testid="problem-button"
          onClick={() => openProblem('A screen stopped working')}
        >
          Save report
        </button>
        <button
          type="button"
          class="problem-close"
          onClick={() => {
            // Don't reopen the build by itself: it may be what broke. It stays in My builds.
            noteClosed();
            location.reload();
          }}
        >
          Go to start
        </button>
      </main>
    );
  }
}
