import type { ParamSpec, ParamValue } from '../audio/types';
import { formatValue, fromUnit, toUnit } from './format';

interface Props {
  spec: ParamSpec;
  value: ParamValue;
  onChange(value: ParamValue): void;
}

export function ParamControl({ spec, value, onChange }: Props) {
  if (spec.type === 'enum') {
    return (
      <div className="param">
        <span className="param-label">{spec.label}</span>
        <div className="segmented nodrag">
          {spec.options.map((opt) => (
            <button
              key={opt}
              className={opt === value ? 'active' : ''}
              onClick={() => onChange(opt)}
              title={opt}
            >
              {abbreviate(opt)}
            </button>
          ))}
        </div>
      </div>
    );
  }

  const v = Number(value);
  return (
    <label className="param" title="Double-click to reset" onDoubleClick={() => onChange(spec.default)}>
      <span className="param-label">{spec.label}</span>
      <input
        className="nodrag nowheel"
        type="range"
        min={0}
        max={1}
        step={0.001}
        value={toUnit(spec, v)}
        onChange={(e) => onChange(fromUnit(spec, Number(e.target.value)))}
      />
      <span className="param-value">{formatValue(spec, v)}</span>
    </label>
  );
}

const ABBREVIATIONS: Record<string, string> = {
  sine: 'sin',
  triangle: 'tri',
  sawtooth: 'saw',
  square: 'sqr',
  lowpass: 'LP',
  highpass: 'HP',
  bandpass: 'BP',
  notch: 'notch',
};

function abbreviate(option: string) {
  return ABBREVIATIONS[option] ?? option;
}
