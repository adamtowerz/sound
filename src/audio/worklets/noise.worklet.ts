/**
 * Runs on the audio thread. This is also the template for heavier DSP: a
 * processor can instantiate a WebAssembly module (sent over `port`) and call
 * into it from process().
 */
type Color = 'white' | 'pink' | 'brown';

class NoiseProcessor extends AudioWorkletProcessor {
  private color: Color;
  private running = true;
  // Paul Kellet's pink noise filter state.
  private b = new Float32Array(7);
  private brown = 0;

  constructor(options?: AudioWorkletNodeOptions) {
    super(options);
    this.color = (options?.processorOptions?.color as Color) ?? 'white';
    this.port.onmessage = (e: MessageEvent<{ color?: Color; stop?: boolean }>) => {
      if (e.data.color) this.color = e.data.color;
      if (e.data.stop) this.running = false;
    };
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0][0];
    if (!out) return this.running;
    const b = this.b;
    for (let i = 0; i < out.length; i++) {
      const white = Math.random() * 2 - 1;
      switch (this.color) {
        case 'white':
          out[i] = white;
          break;
        case 'pink':
          b[0] = 0.99886 * b[0] + white * 0.0555179;
          b[1] = 0.99332 * b[1] + white * 0.0750759;
          b[2] = 0.969 * b[2] + white * 0.153852;
          b[3] = 0.8665 * b[3] + white * 0.3104856;
          b[4] = 0.55 * b[4] + white * 0.5329522;
          b[5] = -0.7616 * b[5] - white * 0.016898;
          out[i] = (b[0] + b[1] + b[2] + b[3] + b[4] + b[5] + b[6] + white * 0.5362) * 0.11;
          b[6] = white * 0.115926;
          break;
        case 'brown':
          this.brown = (this.brown + 0.02 * white) / 1.02;
          out[i] = this.brown * 3.5;
          break;
      }
    }
    // Returning false lets the browser garbage-collect the processor.
    return this.running;
  }
}

registerProcessor('noise', NoiseProcessor);
