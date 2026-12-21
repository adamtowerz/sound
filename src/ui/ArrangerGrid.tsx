import { formatPattern, parsePattern, STEPS } from '../audio/pattern';
import { LANES } from '../audio/modules/arranger';
import { usePlayhead } from './SequencerGrid';

interface Props {
  nodeId: string;
  sequence: string;
  onChange(sequence: string): void;
}

/**
 * The Arranger's grid: a column per step (a bar, at ÷16), a row per lane.
 * Each row lines up with the output jack it feeds, on the right edge. A step
 * picks at most one lane; an empty step keeps the last one (shaded). The song
 * loops after its last choice; later steps are dimmed.
 */
export function ArrangerGrid({ nodeId, sequence: text, onChange }: Props) {
  const sequence = parsePattern(text);
  const { playing, step: playhead, lane: playingLane } = usePlayhead(nodeId);
  const length = Math.max(1, ...sequence.map((s, i) => (s.length ? i + 1 : 0)));

  const toggle = (step: number, lane: number) => {
    const next = sequence.map((s, i) => (i === step ? (s[0] === lane ? [] : [lane]) : s));
    onChange(formatPattern(next));
  };

  // Which lane is in force at each step, so held steps show it too.
  let current: number | undefined;
  const inForce = sequence.map((s) => (current = s.length ? s[0] : current));
  // Rows sit at the same heights as the outputs: centred at 1/5, 2/5 … of the band.
  const slice = 100 / (LANES.length + 1);

  return (
    <div className="arranger">
      <div className="arranger-bars" style={{ height: `${slice / 2}%` }}>
        <span />
        {Array.from({ length: STEPS }, (_, step) => (
          <span key={step} className={step === playhead && playing ? 'playhead' : ''}>
            {step + 1}
          </span>
        ))}
      </div>
      {LANES.map((name, lane) => (
        <div
          key={name}
          className={`arranger-row ${playing && playingLane === lane ? 'live' : ''}`}
          style={{ top: `calc(${(lane + 0.5) * slice}% + 3px)`, height: `calc(${slice}% - 6px)` }}
        >
          <span className="arranger-name">{name}</span>
          {sequence.map((s, step) => (
            <div
              key={step}
              className={[
                'arranger-cell',
                s[0] === lane && 'on',
                s[0] !== lane && inForce[step] === lane && step < length && 'held',
                step >= length && 'outside',
                step === playhead && playing && 'playhead',
                step % 4 === 0 && 'beat',
              ]
                .filter(Boolean)
                .join(' ')}
              title={`Bar ${step + 1}: lane ${name}`}
              onPointerDown={(e) => {
                if (e.button === 0) toggle(step, lane);
              }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}
