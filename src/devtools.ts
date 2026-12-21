import { engine } from './audio/engine';

// Handy from the browser console during development: `sound.engine`, and
// `editor` (set once tldraw mounts).
Object.assign(window, { sound: { engine } });
