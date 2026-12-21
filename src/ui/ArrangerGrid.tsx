import { formatPattern, parsePattern, SLOT_NAMES, STEPS } from '../audio/pattern';
import { usePlayhead } from './SequencerGrid';

interface Props {
  nodeId: string;
  sequence: string;
  onChange(sequence: string): void;
}

/**
 * The Arranger's grid: a column per step (a bar, at ÷16), a row per pattern
 * slot. Each step picks at most one pattern; an empty step keeps whatever is
 * playing. The song loops after its last chosen step; later steps are dimmed.
 */
export function ArrangerGrid({ nodeId, sequence: text, onChange }: Props) {
  const sequence = parsePattern(text);
  const { playing, step: playhead } = usePlayhead(nodeId);
  const length = Math.max(1, ...sequence.map((s, i) => (s.length ? i + 1 : 0)));

  const toggle = (step: number, slot: number) => {
    const next = sequence.map((s, i) => (i === step ? (s[0] === slot ? [] : [slot]) : s));
    onChange(formatPattern(next));
  };

  // Which pattern is in force at each step, so held steps show it too.
  let current: number | undefined;
  const inForce = sequence.map((s) => (current = s.length ? s[0] : current));

  return (
    <div className="arranger">
      <div className="arranger-bars">
        <span />
        {Array.from({ length: STEPS }, (_, step) => (
          <span key={step} className={step === playhead && playing ? 'playhead' : ''}>
            {step + 1}
          </span>
        ))}
      </div>
      {SLOT_NAMES.map((name, slot) => (
        <div key={name} className="arranger-row">
          <span className="arranger-name">{name}</span>
          {sequence.map((s, step) => (
            <div
              key={step}
              className={[
                'arranger-cell',
                s[0] === slot && 'on',
                s[0] !== slot && inForce[step] === slot && step < length && 'held',
                step >= length && 'outside',
                step === playhead && playing && 'playhead',
                step % 4 === 0 && 'beat',
              ]
                .filter(Boolean)
                .join(' ')}
              title={`Bar ${step + 1}: pattern ${name}`}
              onPointerDown={(e) => {
                if (e.button === 0) toggle(step, slot);
              }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}
