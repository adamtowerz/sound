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
import { formatPattern, STEPS } from '../audio/pattern';
import type { ParamValues } from '../audio/types';
import { audioFocus, canBeHeard } from './audioFocus';
import { renameClip, selectClipCables, selectedClips, selectedWires } from './clipActions';
import { getWireClips } from './clips';
import { editedGroup } from './groupLook';
import { canGroup, canUngroup } from './groups';
import { macroCandidates } from './makeMacro';
import { describeModule, setModuleParams } from './macros';
import type { ModuleShape } from './ModuleShapeUtil';
import { openMacro } from './openMacros';
import { nodeIdOf } from './scope';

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
      <FocusMenuGroup />
      {module && <ModuleMenuGroup module={module} />}
      <CombineMenuGroup />
      <CableMenuGroup />
      <DefaultContextMenuContent />
    </DefaultContextMenu>
  );
}

/** Switches every selected module off, or back on if they're all off already. A macro's sockets can't be: they do nothing but pass things on. */
function DisableMenuGroup() {
  const editor = useEditor();
  const modules = useValue('modules to disable', () => macroCandidates(editor), [editor]);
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

/** Keeps the selected module or group the one that's heard. */
function FocusMenuGroup() {
  const editor = useEditor();
  const nodeId = useValue('to focus', () => {
    const only = editor.getOnlySelectedShape();
    return only && canBeHeard(only) ? nodeIdOf(editor, only.id) : null;
  }, [editor]);
  const focused = useValue('has audio focus', () => audioFocus.get() === nodeId, [nodeId]);
  if (!nodeId) return null;
  return (
    <TldrawUiMenuGroup id="focus">
      <TldrawUiMenuItem id="audio-focus" label={focused ? 'Unfocus audio' : 'Focus audio'} onSelect={() => void audioFocus.set(focused ? null : nodeId)} />
    </TldrawUiMenuGroup>
  );
}

/** Holding the selected modules together, or turning them into one. */
function CombineMenuGroup() {
  const editor = useEditor();
  const any = useValue('macro candidates', () => macroCandidates(editor).length > 0, [editor]);
  const group = useValue('can group', () => canGroup(editor), [editor]);
  const ungroup = useValue('can ungroup', () => canUngroup(editor), [editor]);
  const only = useValue('only group', () => (editor.getOnlySelectedShape()?.type === 'group' ? editor.getOnlySelectedShapeId() : null), [editor]);
  if (!any && !group && !ungroup) return null;
  return (
    <TldrawUiMenuGroup id="combine">
      {only && <TldrawUiMenuItem id="edit-group" label="Name and color…" onSelect={() => void editedGroup.set(editor, only)} />}
      {group && <TldrawUiMenuActionItem actionId="toggle-group" />}
      {ungroup && <TldrawUiMenuActionItem actionId="ungroup" />}
      {any && <TldrawUiMenuActionItem actionId="make-macro" />}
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
  const { def } = describeModule(module);
  if (!def) return null;

  const apply = (action: ModuleAction) => {
    const current = editor.getShape(module.id);
    if (!current || !editor.isShapeOfType(current, 'module')) return;
    editor.markHistoryStoppingPoint(action.id);
    const changes = action.run(current.props.params);
    if (action === resetKnobs) {
      for (const spec of def.params) if (spec.type !== 'data') changes[spec.id] = spec.default;
    }
    setModuleParams(editor, module.id, changes);
  };

  return (
    <TldrawUiMenuGroup id="module">
      {module.props.macro && <TldrawUiMenuItem id="open-macro" label="Open macro" onSelect={() => openMacro(editor, module.id)} />}
      {[...(ACTIONS[def.type] ?? []), resetKnobs].map((action) => (
        <TldrawUiMenuItem key={action.id} id={action.id} label={action.label} onSelect={() => apply(action)} />
      ))}
    </TldrawUiMenuGroup>
  );
}
