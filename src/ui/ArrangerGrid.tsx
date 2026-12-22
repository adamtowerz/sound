import { useEffect, useRef } from 'react';
import { LANES } from '../audio/modules/arranger';
import { formatPattern, parsePattern, STEPS, toggleNote } from '../audio/pattern';
import { usePlayhead } from './SequencerGrid';

interface Props {
  nodeId: string;
  sequence: string;
  /** Steps in the song; later ones are dimmed. */
  length: number;
  onChange(sequence: string): void;
}

/**
 * The Arranger's grid: a column per step (a bar, at ÷16), a row per lane,
 * each row lined up with the output jack it feeds on the right edge. A step
 * holds any set of lanes: click a cell to add or remove a lane; several in a
 * column play together, an empty column is silence. Drag to paint (or erase,
 * if the drag started on a filled cell) across bars.
 */
export function ArrangerGrid({ nodeId, sequence: text, length, onChange }: Props) {
  const sequence = parsePattern(text);
  const { playing, step: playhead, lanes: live = 0 } = usePlayhead(nodeId);
  const paint = useRef<'draw' | 'erase' | null>(null);

  useEffect(() => {
    const end = () => (paint.current = null);
    window.addEventListener('pointerup', end);
    return () => window.removeEventListener('pointerup', end);
  }, []);

  const setCell = (step: number, lane: number, on: boolean) => {
    if (sequence[step].includes(lane) === on) return;
    onChange(formatPattern(sequence.map((s, i) => (i === step ? toggleNote(s, lane) : s))));
  };

  // Rows sit at the same heights as the outputs: centred at 1/5, 2/5 … of the band.
  const slice = 100 / (LANES.length + 1);

  return (
    <div className="arranger" onPointerLeave={() => (paint.current = null)}>
      <div className="arranger-bars" style={{ height: `${slice / 2}%` }}>
        <span />
        {Array.from({ length: STEPS }, (_, step) => (
          <span key={step} className={[step === playhead && playing && 'playhead', step >= length && 'outside'].filter(Boolean).join(' ')}>
            {step + 1}
          </span>
        ))}
      </div>
      {LANES.map((name, lane) => (
        <div
          key={name}
          className={`arranger-row ${playing && live & (1 << lane) ? 'live' : ''}`}
          style={{ top: `calc(${(lane + 0.5) * slice}% + 3px)`, height: `calc(${slice}% - 6px)` }}
        >
          <span className="arranger-name">{name}</span>
          {sequence.map((s, step) => (
            <div
              key={step}
              className={[
                'arranger-cell',
                s.includes(lane) && 'on',
                step >= length && 'outside',
                step === playhead && playing && 'playhead',
                step % 4 === 0 && 'beat',
              ]
                .filter(Boolean)
                .join(' ')}
              title={`Bar ${step + 1}: lane ${name}`}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                const erasing = s.includes(lane);
                paint.current = erasing ? 'erase' : 'draw';
                setCell(step, lane, !erasing);
              }}
              onPointerEnter={() => paint.current && setCell(step, lane, paint.current === 'draw')}
            />
          ))}
        </div>
      ))}
    </div>
  );
}
