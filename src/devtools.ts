import { engine } from './audio/engine';
import { usePatch } from './store/patch';

// Handy from the browser console during development: `sound.engine`, `sound.patch.getState()`.
Object.assign(window, { sound: { engine, patch: usePatch } });
