import { useEffect, useMemo, useRef } from 'react';
import { Tldraw, useValue, type Editor } from 'tldraw';
import { canvasProps } from '../canvas/canvasProps';
import { closeMacros, getMacro, linkMacro, openMacros, renameMacro, type OpenMacro } from '../canvas/openMacros';
import { setUpCanvas } from '../canvas/setUpCanvas';
import { notALogin } from './notALogin';
import { Palette } from './Palette';

/** The macros that are open, each in a window over the canvas it's on. */
export function MacroEditors() {
  const open = useValue(openMacros);
  return open.map((macro, i) => <MacroEditor key={macro.prefix} macro={macro} depth={i + 1} />);
}

const nameOf = (macro: OpenMacro) => getMacro(macro.parent, macro.shapeId)?.props.macro.name ?? '';

function MacroEditor({ macro, depth }: { macro: OpenMacro; depth: number }) {
  const editor = useRef<Editor | null>(null);
  const name = useValue('macro name', () => nameOf(macro), [macro]);
  const path = useValue('macro path', () => openMacros.get().slice(0, depth - 1).map(nameOf), [depth]);
  const close = () => closeMacros(depth - 1);

  const onMount = useMemo(
    () => (mounted: Editor) => {
      editor.current = mounted;
      const cleanUp = setUpCanvas(mounted, macro.prefix);
      const unlink = linkMacro(mounted, macro);
      // A frame later, when the canvas has been measured.
      requestAnimationFrame(() => {
        const bounds = mounted.getCurrentPageBounds()?.clone();
        if (bounds) {
          // Leave room for the palette.
          const room = bounds.w * 0.12;
          bounds.x -= room;
          bounds.w += room;
          mounted.zoomToBounds(bounds, { targetZoom: 1, inset: 60 });
        }
        mounted.focus();
      });
      if (import.meta.env.DEV) Object.assign(window, { macroEditor: mounted });
      return () => {
        unlink();
        cleanUp();
      };
    },
    [macro],
  );

  // Escape does its usual jobs first (ending a drag, deselecting), and closes the macro when there's nothing left to cancel.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const e2 = editor.current;
      if (e.key !== 'Escape' || !e2 || openMacros.get().at(-1) !== macro) return;
      if (e.target instanceof HTMLElement && e.target.closest('input, dialog, [role="menu"]')) return;
      if (!e2.isIn('select.idle') || e2.getSelectedShapeIds().length || e2.menus.hasAnyOpenMenus()) return;
      e.stopPropagation();
      closeMacros(depth - 1);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [macro, depth]);

  return (
    <div className="macro-backdrop" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="macro-window" role="dialog" aria-label={`Macro: ${name}`}>
        <header>
          <nav>
            <button onClick={() => closeMacros(0)}>Canvas</button>
            {path.map((n, i) => (
              <button key={i} onClick={() => closeMacros(i + 1)}>
                {n}
              </button>
            ))}
          </nav>
          <input
            {...notALogin}
            value={name}
            aria-label="Macro name"
            title="Rename"
            maxLength={32}
            size={Math.max(6, name.length + 1)}
            onChange={(e) => renameMacro(macro, e.target.value)}
            onBlur={() => editor.current?.focus()}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === 'Escape') && e.currentTarget.blur()}
          />
          <button className="macro-close" title="Close (Esc)" onClick={close}>
            Close
          </button>
        </header>
        <div className="macro-canvas">
          <Tldraw {...canvasProps} onMount={onMount}>
            <Palette inMacro />
          </Tldraw>
        </div>
      </div>
    </div>
  );
}
