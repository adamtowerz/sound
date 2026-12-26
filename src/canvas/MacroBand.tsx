import { useEditor, useValue } from 'tldraw';
import { useRef, type PointerEvent } from 'react';
import { notALogin } from '../ui/notALogin';
import { drawMiniature } from '../ui/macroViz';
import { useFrame } from '../ui/frames';
import { setupCanvas, wantsResize } from '../ui/signal';
import type { ParamValue, ParamValues } from '../audio/types';
import { openMacro } from './openMacros';
import { interfaceNodes, miniatureOf, type MacroContent } from './macros';
import type { ModuleShape } from './ModuleShapeUtil';
import type { ModuleLayout } from './layout';

/** The macro's picture of its insides. A click (not a drag) opens it. */
export function MacroBand({ shape, macro, nodeId, layout }: { shape: ModuleShape; macro: MacroContent; nodeId: string; layout: ModuleLayout }) {
  const editor = useEditor();
  const canvas = useRef<HTMLCanvasElement>(null);
  const { width, height } = layout.band;
  const picture = miniatureOf(macro);
  const drawn = useRef<object | null>(null);

  useFrame(
    nodeId,
    (_, settle) => {
      const el = canvas.current;
      if (!el || (!settle && drawn.current === picture && !wantsResize(el, width))) return;
      drawn.current = picture;
      drawMiniature(setupCanvas(el, width, height), width, height, picture, nodeId);
    },
    { canvas: true },
  );

  // The canvas captures the pointer for dragging, so the release is caught on the window.
  const onPointerDown = (down: PointerEvent) => {
    if (down.button !== 0 || down.shiftKey || down.metaKey || down.ctrlKey || down.altKey || !editor.isIn('select.idle')) return;
    const release = (up: globalThis.PointerEvent) => {
      window.removeEventListener('pointerup', release, true);
      window.removeEventListener('pointercancel', release, true);
      if (up.type === 'pointerup' && Math.hypot(up.clientX - down.clientX, up.clientY - down.clientY) < 4) {
        // Once the canvas has finished with this click.
        requestAnimationFrame(() => openMacro(editor, shape.id));
      }
    };
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', release, true);
  };

  return (
    <div className="macro-picture" title="Click to open" onPointerDown={onPointerDown}>
      <canvas ref={canvas} className="viz" style={{ width, height }} />
    </div>
  );
}

/** An interface node's band: the name of its socket, and where on the macro that is. */
export function SocketBand({ shape, params, setParam }: { shape: ModuleShape; params: ParamValues; setParam(id: string, value: ParamValue): void }) {
  const editor = useEditor();
  const place = useValue(
    'socket place',
    () => {
      for (const side of ['in', 'out'] as const) {
        const nodes = interfaceNodes(editor.getCurrentPageShapes(), side);
        const i = nodes.findIndex((s) => s.id === shape.id);
        if (i >= 0) return `${side === 'in' ? 'Left' : 'Right'} side, ${i + 1} of ${nodes.length}`;
      }
      return '';
    },
    [editor, shape.id],
  );
  return (
    <div className="socket">
      <input
        {...notALogin}
        value={String(params.name ?? '')}
        aria-label="Name on the macro"
        title="Name on the macro"
        maxLength={16}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setParam('name', e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
        }}
      />
      <span>{place}</span>
    </div>
  );
}
