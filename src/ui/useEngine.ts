import { useSyncExternalStore } from 'react';
import { engine } from '../audio/engine';

const subscribe = (listener: () => void) => engine.subscribe(listener);

export function useEngineStatus() {
  return useSyncExternalStore(subscribe, () => engine.status);
}

/** Whether a node is the one soloed through the preview bus. A yes or no, so the others don't render again when it changes. */
export function useIsPreviewing(nodeId: string) {
  return useSyncExternalStore(subscribe, () => engine.previewing === nodeId);
}
