// `?worker&url` makes Vite bundle the worklet (resolving its imports) and give
// us a URL for audioWorklet.addModule().
import compressorUrl from './compressor.worklet.ts?worker&url';
import limiterUrl from './limiter.worklet.ts?worker&url';
import noiseUrl from './noise.worklet.ts?worker&url';
import reverbUrl from './reverb.worklet.ts?worker&url';

export const WORKLET_URLS = [noiseUrl, compressorUrl, limiterUrl, reverbUrl];
