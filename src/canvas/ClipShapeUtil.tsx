import { HTMLContainer, Rectangle2d, ShapeUtil, T, useEditor, useIsEditing, useValue, type Editor, type RecordProps, type TLShape, type TLShapeId } from 'tldraw';
import { useEffect, useRef, useState } from 'react';
import { engine } from '../audio/engine';
import { notALogin } from '../ui/notALogin';
import type { PortSpec } from '../audio/types';
import { useFrame } from '../ui/frames';
import { COLORS, latest, levels, samples, setupCanvas } from '../ui/signal';
import { CLIP_PITCH, type ClipAxis } from './cable';
import { getClipWires, pulledWire } from './clips';
import { describeModule } from './macros';
import { plugType } from './Port';
import { nodeIdOf } from './scope';
import { getWireBindings } from './WireBindingUtil';

declare module 'tldraw' {
  export interface TLGlobalShapePropsMap {
    clip: { axis: ClipAxis; label: string };
  }
}

/** Holds a bundle of cables at a fixed pitch. Its origin is its centre, so it stays put as cables join and leave. */
export type ClipShape = TLShape<'clip'>;

const THICKNESS = 8;
/** Room around the bracket that still counts as grabbing it. */
const GRIP = 4;

/** The bracket's size on the page. */
function clipSize(axis: ClipAxis, count: number) {
  const across = Math.max(1, count) * CLIP_PITCH + 7;
  return axis === 'horizontal' ? { width: THICKNESS, height: across } : { width: across, height: THICKNESS };
}

export class ClipShapeUtil extends ShapeUtil<ClipShape> {
  static override type = 'clip' as const;
  static override props: RecordProps<ClipShape> = {
    axis: T.literalEnum('horizontal', 'vertical'),
    label: T.string,
  };

  getDefaultProps(): ClipShape['props'] {
    return { axis: 'horizontal', label: '' };
  }

  /** Editing a clip is renaming it. */
  override canEdit() {
    return true;
  }
  override canResize() {
    return false;
  }
  override hideResizeHandles() {
    return true;
  }
  override hideRotateHandle() {
    return true;
  }
  override hideSelectionBoundsBg() {
    return true;
  }
  override hideSelectionBoundsFg() {
    return true;
  }

  getGeometry(clip: ClipShape) {
    const { width, height } = clipSize(clip.props.axis, getClipWires(this.editor, clip.id).length);
    return new Rectangle2d({ x: -width / 2 - GRIP, y: -height / 2 - GRIP, width: width + GRIP * 2, height: height + GRIP * 2, isFilled: true });
  }

  component(clip: ClipShape) {
    return <Clip clip={clip} />;
  }

  getIndicatorPath(clip: ClipShape) {
    const { width, height } = clipSize(clip.props.axis, getClipWires(this.editor, clip.id).length);
    const path = new Path2D();
    path.roundRect(-width / 2, -height / 2, width, height, 2);
    return path;
  }
}

/** One cable in a clip, as described to the user. */
interface Strand {
  wireId: TLShapeId;
  type: 'audio' | 'cv' | 'gate';
  kind: string;
  /** As the engine knows it. */
  sourceId?: string;
  sourcePort?: string;
  sourceName: string;
  target?: { id: string; port: string };
  name: string;
}

/** A port's name mid-sentence: lower case, but acronyms (CV, FM) keep their capitals. */
const portName = (port?: PortSpec) => (!port ? '' : port.label === port.label.toUpperCase() ? port.label : port.label.charAt(0).toLowerCase() + port.label.slice(1));

function getStrands(editor: Editor, clip: TLShapeId): Strand[] {
  return getClipWires(editor, clip).map((wireId) => {
    const { start, end } = getWireBindings(editor, wireId);
    const side = (binding: typeof start, ports: 'inputs' | 'outputs') => {
      const shape = binding && editor.getShape(binding.toId);
      const def = shape && editor.isShapeOfType(shape, 'module') ? describeModule(shape).def : undefined;
      return { def, port: def?.[ports].find((p: PortSpec) => p.id === binding?.props.portId) };
    };
    const from = side(start, 'outputs');
    const to = side(end, 'inputs');
    const type = to.port ? plugType(to.port) : from.port?.kind === 'audio' ? 'audio' : 'gate';
    const kind = from.port?.kind === 'note' ? 'Notes' : from.port?.kind === 'trigger' ? 'Clock' : type === 'cv' ? 'Modulation' : 'Audio';
    return {
      wireId,
      type,
      kind,
      sourceId: start && nodeIdOf(editor, start.toId),
      sourcePort: start?.props.portId,
      sourceName: from.def?.label ?? '',
      target: end && { id: nodeIdOf(editor, end.toId), port: end.props.portId },
      name: `${from.def?.label ?? '…'} → ${to.def?.label ?? '…'} ${portName(to.port)}`,
    };
  });
}

/** What a bundle is, in a word: where it all comes from, else what it all carries. */
function describe(strands: Strand[]): string {
  if (strands.length < 2) return '';
  const same = (key: 'sourceName' | 'kind') => (strands.every((s) => s[key] === strands[0][key]) ? strands[0][key] : '');
  // Several cables from one output are best told by what they carry.
  const oneSource = strands.every((s) => s.sourceId === strands[0].sourceId && s.sourcePort === strands[0].sourcePort);
  return `${(!oneSource && same('sourceName')) || same('kind') || 'Mixed'} ×${strands.length}`;
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function Clip({ clip }: { clip: ClipShape }) {
  const editor = useEditor();
  const kept = useRef<Strand[]>([]);
  const strands = useValue(
    'clip strands',
    () => {
      const next = getStrands(editor, clip.id);
      return sameJson(kept.current, next) ? kept.current : (kept.current = next);
    },
    [editor, clip.id],
  );
  const selected = useValue('clip selected', () => editor.getSelectedShapeIds().includes(clip.id), [editor, clip.id]);
  const target = useValue('clip target', () => pulledWire.get(editor)?.clipId === clip.id, [editor, clip.id]);
  const open = useValue(
    'clip open',
    () => editor.isIn('select.idle') && (editor.getHoveredShapeId() === clip.id || editor.getOnlySelectedShapeId() === clip.id),
    [editor, clip.id],
  );
  const editing = useIsEditing(clip.id);

  const { axis } = clip.props;
  const { width, height } = clipSize(axis, strands.length);
  const label = clip.props.label || describe(strands);
  const beside = axis === 'horizontal' ? { left: 0, top: height / 2 + 5, transform: 'translateX(-50%)' } : { left: width / 2 + 6, top: 0, transform: 'translateY(-50%)' };

  return (
    <HTMLContainer className={`clip ${axis} ${selected ? 'selected' : ''} ${target ? 'target' : ''}`}>
      <div className="clip-body" style={{ left: -width / 2, top: -height / 2, width, height }} />
      {editing ? (
        <ClipName clip={clip} placeholder={describe(strands) || 'Name'} style={beside} />
      ) : (
        label && (
          <span className="clip-label" style={beside}>
            {label}
          </span>
        )
      )}
      {open && !editing && strands.length > 0 && (
        <div className="clip-scope" style={{ left: axis === 'horizontal' ? 0 : width / 2 + 6, top: height / 2 + (axis === 'horizontal' ? (label ? 24 : 8) : 12), transform: axis === 'horizontal' ? 'translateX(-50%)' : undefined }}>
          {strands.map((s) => (
            <StrandRow key={s.wireId} clipId={nodeIdOf(editor, clip.id)} strand={s} />
          ))}
        </div>
      )}
    </HTMLContainer>
  );
}

function ClipName({ clip, placeholder, style }: { clip: ClipShape; placeholder: string; style: React.CSSProperties }) {
  const editor = useEditor();
  const [text, setText] = useState(clip.props.label);
  const cancelled = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  // A frame later: the canvas takes focus itself at the end of a double-click.
  useEffect(() => {
    const frame = requestAnimationFrame(() => input.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);
  const save = () => {
    if (!cancelled.current && text.trim() !== clip.props.label) {
      editor.markHistoryStoppingPoint('rename clip');
      editor.updateShape({ id: clip.id, type: 'clip', props: { label: text.trim() } });
    }
  };
  return (
    <input
      {...notALogin}
      className="clip-label clip-name"
      style={{ ...style, width: `${Math.max(text.length, placeholder.length, 4) + 3}ch` }}
      ref={input}
      value={text}
      placeholder={placeholder}
      onChange={(e) => setText(e.target.value)}
      onFocus={(e) => e.target.select()}
      onBlur={save}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key !== 'Enter' && e.key !== 'Escape') return;
        cancelled.current = e.key === 'Escape';
        e.currentTarget.blur();
        editor.complete();
      }}
    />
  );
}

const TRACE = { width: 72, height: 14 };

/** One cable's line in the clip's scope: what it joins, and what it's carrying. */
function StrandRow({ clipId, strand }: { clipId: string; strand: Strand }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const history = useRef<number[]>([]);

  useFrame(
    clipId,
    () => {
      if (!canvas.current) return;
      const { width, height } = TRACE;
      const g = setupCanvas(canvas.current, width, height);
      g.clearRect(0, 0, width, height);
      g.strokeStyle = COLORS.text;
      g.lineWidth = 1;
      g.beginPath();
      const analyser = strand.type !== 'gate' && strand.sourceId ? engine.getAnalyser(strand.sourceId, strand.sourcePort) : null;
      if (strand.type === 'audio' && analyser) {
        const data = samples(analyser);
        // Scaled to its own peak: this is for telling signals apart, and quiet ones would be flat. Near silence stays flat.
        const peak = Math.max(0.02, levels(analyser).peak);
        for (let x = 0; x <= width; x++) g.lineTo(x, height / 2 - (data[Math.floor((x / width) * (data.length / 2 - 1))] / peak) * (height / 2 - 1));
      } else {
        // Slow signals and notes are shown over the last second or so.
        const now = analyser ? latest(analyser) : strand.target && engine.isGateOpen(strand.target.id, strand.target.port) ? 1 : 0;
        history.current.push(Math.max(-1, Math.min(1, now)));
        if (history.current.length > width) history.current.shift();
        const from = width - history.current.length;
        history.current.forEach((v, i) => g.lineTo(from + i, strand.type === 'gate' ? height - 2 - v * (height - 4) : height / 2 - v * (height / 2 - 1)));
      }
      g.stroke();
    },
    { canvas: true },
  );

  return (
    <div className="clip-strand">
      <span>{strand.name}</span>
      <canvas ref={canvas} style={TRACE} />
    </div>
  );
}
