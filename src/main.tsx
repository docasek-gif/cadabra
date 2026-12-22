import { render } from 'preact';
import { registerSW } from 'virtual:pwa-register';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ProblemHost } from './components/ProblemCard';
import { installErrorLog } from './log/errorLog';
import './styles.css';

installErrorLog();

// Offline support. A new version waits until the app is closed and reopened.
registerSW({ immediate: true });

const root = document.getElementById('app')!;

// ?dev opens the temporary engine test page. It is loaded separately, so the
// home screen never downloads the 3D view or the CAD engine.
if (new URLSearchParams(location.search).has('dev')) {
  void import('./dev/DevPage').then(({ DevPage }) =>
    render(
      <>
        <DevPage />
        <ProblemHost />
      </>,
      root,
    ),
  );
} else {
  // The problem card sits beside the app, so it opens even when a screen has broken.
  render(
    <>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
      <ProblemHost />
    </>,
    root,
  );
}
