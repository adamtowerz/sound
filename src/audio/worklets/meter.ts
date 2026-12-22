/** Samples between meter reports to the main thread (~60 per second at 48 kHz, one per drawn frame). */
export const REPORT_EVERY = 768;

/** The highest level in a block, over all its channels, or `from` if that's higher. */
export function peakOf(channels: Float32Array[], from: number): number {
  let max = from;
  for (const block of channels) for (let i = 0; i < block.length; i++) max = Math.max(max, Math.abs(block[i]));
  return max;
}
