import { render } from 'preact';
import { registerSW } from 'virtual:pwa-register';
import { App } from './App';
import { installErrorLog } from './log/errorLog';
import './styles.css';

installErrorLog();

// Offline support. A new version waits until the app is closed and reopened.
registerSW({ immediate: true });

render(<App />, document.getElementById('app')!);
