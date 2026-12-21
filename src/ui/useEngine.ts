import { useSyncExternalStore } from 'react';
import { engine } from '../audio/engine';

const subscribe = (listener: () => void) => engine.subscribe(listener);

export function useEngineStatus() {
  return useSyncExternalStore(subscribe, () => engine.status);
}

/** Id of the node currently soloed through the preview bus. */
export function usePreviewing() {
  return useSyncExternalStore(subscribe, () => engine.previewing);
}
