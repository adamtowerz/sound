import {
  DefaultContextMenu,
  DefaultContextMenuContent,
  TldrawUiMenuActionItem,
  TldrawUiMenuGroup,
  TldrawUiMenuItem,
  useEditor,
  useValue,
  type TLUiContextMenuProps,
} from 'tldraw';
import { getModule } from '../audio/modules';
import { formatPattern, STEPS } from '../audio/pattern';
import type { ParamValues } from '../audio/types';
import { renameClip, selectClipCables, selectedClips, selectedWires } from './clipActions';
import { getWireClips } from './clips';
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
      <DisableMenuGroup />
      {module && <ModuleMenuGroup module={module} />}
      <CableMenuGroup />
      <DefaultContextMenuContent />
    </DefaultContextMenu>
  );
}

/** Switches every selected module off, or back on if they're all off already. */
function DisableMenuGroup() {
  const editor = useEditor();
  const modules = useValue('selected modules', () => editor.getSelectedShapes().filter((s) => editor.isShapeOfType(s, 'module')), [editor]);
  if (!modules.length) return null;
  const disabled = modules.some((m) => !m.props.disabled);
  const label = `${disabled ? 'Disable' : 'Enable'}${modules.length > 1 ? ` ${modules.length} modules` : ''}`;
  const toggle = () => {
    editor.markHistoryStoppingPoint('toggle-disabled');
    editor.updateShapes(modules.map((m) => ({ id: m.id, type: 'module' as const, props: { disabled } })));
  };
  return (
    <TldrawUiMenuGroup id="disable">
      <TldrawUiMenuItem id="toggle-disabled" label={label} onSelect={toggle} />
    </TldrawUiMenuGroup>
  );
}

/** Commands for selected cables and clips. */
function CableMenuGroup() {
  const editor = useEditor();
  const wires = useValue('wires', () => selectedWires(editor).length, [editor]);
  const clipped = useValue('clipped', () => selectedWires(editor).some((id) => getWireClips(editor, id).length > 0), [editor]);
  const clips = useValue('clips', () => selectedClips(editor).length, [editor]);
  if (!wires && !clips) return null;
  return (
    <TldrawUiMenuGroup id="cables">
      {wires > 0 && <TldrawUiMenuActionItem actionId="clip-cables" />}
      {clipped && <TldrawUiMenuActionItem actionId="unclip-cables" />}
      {clips > 0 && <TldrawUiMenuActionItem actionId="turn-clip" />}
      {clips === 1 && <TldrawUiMenuItem id="rename-clip" label="Rename clip" onSelect={() => renameClip(editor)} />}
      {clips > 0 && <TldrawUiMenuItem id="select-cables" label="Select its cables" onSelect={() => selectClipCables(editor)} />}
    </TldrawUiMenuGroup>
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
