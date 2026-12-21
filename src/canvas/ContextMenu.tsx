import {
  DefaultContextMenu,
  DefaultContextMenuContent,
  TldrawUiMenuGroup,
  TldrawUiMenuItem,
  useEditor,
  useValue,
  type TLUiContextMenuProps,
} from 'tldraw';
import { getModule } from '../audio/modules';
import { formatPattern, STEPS } from '../audio/pattern';
import type { ParamValues } from '../audio/types';
import type { ModuleShape } from './ModuleShapeUtil';

interface ModuleAction {
  id: string;
  label: string;
  /** The params to change. */
  run(params: ParamValues): ParamValues;
}

const empty = () => formatPattern(Array.from({ length: STEPS }, () => []));

/** Commands a module offers on its context menu, beyond its knobs. */
const ACTIONS: Record<string, ModuleAction[]> = {
  sequencer: [{ id: 'clear-pattern', label: 'Clear pattern', run: () => ({ pattern: empty() }) }],
  arranger: [{ id: 'clear-song', label: 'Clear song', run: () => ({ sequence: empty() }) }],
};

/** Every module: put its knobs back to their defaults (its pattern or song is kept). */
const resetKnobs: ModuleAction = {
  id: 'reset-knobs',
  label: 'Reset knobs',
  run: () => ({}),
};

/** tldraw's context menu, with the right-clicked module's own commands on top. */
export function ContextMenu(props: TLUiContextMenuProps) {
  const editor = useEditor();
  const module = useValue(
    'context menu module',
    () => {
      const shape = editor.getOnlySelectedShape();
      return shape && editor.isShapeOfType(shape, 'module') ? shape : null;
    },
    [editor],
  );

  return (
    <DefaultContextMenu {...props}>
      {module && <ModuleMenuGroup module={module} />}
      <DefaultContextMenuContent />
    </DefaultContextMenu>
  );
}

function ModuleMenuGroup({ module }: { module: ModuleShape }) {
  const editor = useEditor();
  const def = getModule(module.props.moduleType);
  if (!def) return null;

  const apply = (action: ModuleAction) => {
    const current = editor.getShape(module.id);
    if (!current || !editor.isShapeOfType(current, 'module')) return;
    editor.markHistoryStoppingPoint(action.id);
    let params = { ...current.props.params, ...action.run(current.props.params) };
    if (action === resetKnobs) {
      for (const spec of def.params) if (spec.type !== 'data') params = { ...params, [spec.id]: spec.default };
    }
    editor.updateShape({ id: module.id, type: 'module', props: { params } });
  };

  return (
    <TldrawUiMenuGroup id="module">
      {[...(ACTIONS[def.type] ?? []), resetKnobs].map((action) => (
        <TldrawUiMenuItem key={action.id} id={action.id} label={action.label} onSelect={() => apply(action)} />
      ))}
    </TldrawUiMenuGroup>
  );
}
