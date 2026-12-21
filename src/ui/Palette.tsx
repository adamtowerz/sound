import { useReactFlow } from '@xyflow/react';
import { MODULES } from '../audio/modules';
import type { ModuleCategory } from '../audio/types';
import { usePatch } from '../store/patch';

export const DRAG_TYPE = 'application/x-sound-module';

const GROUPS: { category: ModuleCategory; label: string }[] = [
  { category: 'source', label: 'Sources' },
  { category: 'modulator', label: 'Modulators' },
  { category: 'processor', label: 'Processors' },
  { category: 'control', label: 'Control' },
  { category: 'output', label: 'Output' },
];

/** Click to add a module at the centre of the view, or drag it onto the canvas. */
export function Palette() {
  const addModule = usePatch((s) => s.addModule);
  const { screenToFlowPosition } = useReactFlow();

  return (
    <aside className="palette">
      {GROUPS.map((g) => (
        <section key={g.category}>
          <h3>{g.label}</h3>
          {MODULES.filter((m) => m.category === g.category).map((m) => (
            <button
              key={m.type}
              className={`palette-item cat-${m.category}`}
              title={m.description}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData(DRAG_TYPE, m.type);
                e.dataTransfer.effectAllowed = 'copy';
              }}
              onClick={() => {
                const p = screenToFlowPosition({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
                addModule(m.type, { x: p.x - 110 + jitter(), y: p.y - 80 + jitter() });
              }}
            >
              {m.label}
            </button>
          ))}
        </section>
      ))}
    </aside>
  );
}

/** Keeps repeated clicks from stacking modules exactly on top of each other. */
const jitter = () => Math.round((Math.random() - 0.5) * 60);
