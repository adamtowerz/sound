import { useEffect, useRef } from 'react';

/** Oscilloscope view of an analyser, triggered on rising zero crossings for a steady trace. */
export function Scope({ analyser, width = 220, height = 56 }: { analyser: AnalyserNode | null; width?: number; height?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = canvas.current;
    const g = el?.getContext('2d');
    if (!el || !g || !analyser) return;
    const dpr = window.devicePixelRatio || 1;
    el.width = width * dpr;
    el.height = height * dpr;
    g.scale(dpr, dpr);
    const data = new Float32Array(analyser.fftSize);
    const span = analyser.fftSize / 2;
    let frame = 0;

    const draw = () => {
      analyser.getFloatTimeDomainData(data);
      let start = 0;
      for (let i = 1; i < data.length - span; i++) {
        if (data[i - 1] <= 0 && data[i] > 0) {
          start = i;
          break;
        }
      }
      g.clearRect(0, 0, width, height);
      g.strokeStyle = 'rgba(255,255,255,0.12)';
      g.beginPath();
      g.moveTo(0, height / 2);
      g.lineTo(width, height / 2);
      g.stroke();
      g.strokeStyle = '#5eead4';
      g.lineWidth = 1.5;
      g.beginPath();
      for (let i = 0; i < span; i++) {
        const x = (i / span) * width;
        const y = height / 2 - Math.max(-1, Math.min(1, data[start + i])) * (height / 2 - 2);
        if (i === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [analyser, width, height]);

  return <canvas ref={canvas} className="scope" style={{ width, height }} />;
}
