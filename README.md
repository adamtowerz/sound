# Sound

A modular music workstation in the browser. You build instruments on an
infinite [tldraw](https://tldraw.dev) canvas by wiring modules together (oscillators, filters, envelopes and
so on); whatever reaches the **Output** module plays. Selecting a single module
solos it, so you hear exactly what that point in the patch produces.

```sh
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests (vitest)
npm run build      # typecheck + production build
```

In development the audio engine is on `window.sound.engine` and the tldraw
editor on `window.editor`, for poking at from the console.

tldraw runs unlicensed in development (with a small "Get a license"
notice). Production deployments need a [tldraw license key](https://tldraw.dev/pricing),
passed to `<Tldraw licenseKey=…>`.

## Using it

- **Add modules** from the palette: click to drop one at the centre of the view,
  or drag it onto the canvas.
- **Read a module** as one box: a header (status light, name, one live
  readout), a knob column on the left, and a live picture of what the module
  is doing filling the rest. Every input and every parameter is a row in the
  knob column: a socket on the left edge, a knob, and its live value.
- **Wire** by dragging from a socket to one of the opposite direction (outputs
  on the right edge, inputs on the left). Plug shapes tell signal types apart:
  ● audio, ○ modulation, ■ notes. Only matching kinds connect. Drag a wire's
  end to move it, or off a socket to remove it.
- **Turn knobs** by dragging vertically (Shift for fine control); double-click
  to reset; click an option knob to step through its options. A patched cable
  acts on top of its row's knob: the knob still sets the base value, a dot
  shows the live result, and for inputs with a depth (e.g. filter cutoff) the
  outer ring shows the modulation range. Drag the ring to change the depth
  (below the middle inverts it). Every number parameter has a socket.
- **Navigate** with two-finger scroll to pan and pinch to zoom.
- Undo/redo, copy/paste, duplicate and multi-select come from tldraw. Its
  drawing tools, shape styles and media pasting are switched off
  (`src/canvas/restrictTldraw.ts`).
- **Play** the Keys module with the mouse, or the `A W S E D F T G Y H U J K`
  row of your keyboard while it's selected.
- **Sequence** melodies and chords with the Sequencer: click a cell to add a
  note to that step (several in one step play together as a chord), click it
  again to remove it, drag to paint or erase, and press Play. Tempo, gate
  length and octave are adjustable (and patchable) while it plays. The
  Oscillator is paraphonic, so chords sound through one patch: up to 6
  voices, sharing the filter, envelope and amp after it.
- The document is saved in the browser (IndexedDB) automatically.

## Architecture

```
src/
  audio/            Framework-free audio engine
    types.ts        Module/port/param contracts
    modules/        One file per module type (definition + Web Audio implementation)
    worklets/       AudioWorklet processors (audio-thread DSP)
    graph.ts        Pure patch diffing and connection rules (unit tested)
    engine.ts       AudioContext owner; applies graph diffs, routes notes, preview bus
  canvas/           tldraw integration
    ModuleShapeUtil A `module` shape: renders any module from its definition
    WireShapeUtil   A `wire` shape: bezier between two ports, draggable ends
    WireBindingUtil Binds each wire end to a port on a module
    PointingPort    Select-tool state for dragging a new wire out of a port
    layout.ts       Fixed module layout (rows, ports, data band), so port positions are computable
    connections.ts  What's plugged into a module, for its sockets, knobs and jacks
    syncEngine.ts   Feeds the document and selection into the engine
  ui/               Palette, knobs, data-band visualizations, keyboard, sequencer grid
```

**The document is the patch.** Modules are tldraw shapes whose props hold the
module type and parameter values; wires are shapes whose two ends are tldraw
*bindings* to ports on modules. That gives undo, copy/paste and persistence for
free. The port/wire machinery is adapted from tldraw's
[workflow starter kit](https://github.com/tldraw/tldraw/tree/main/templates/workflow) (MIT).

**The UI never touches Web Audio.** `syncEngine` reacts to the tldraw store,
reduces the page to an `AudioGraph` (module ids, types, params and
port-to-port connections) and hands it to the engine, which diffs it against
what it has built and applies only the difference: create/dispose modules, set
changed params, connect/disconnect edges. Dragging modules around costs
nothing audio-wise.

**Module layout is computed, not measured.** tldraw needs a shape's geometry
synchronously, so module sections have fixed heights (`canvas/layout.ts`,
mirrored in `styles.css`) and port positions follow from the definition.

**Inputs and parameters are one concept.** An input can name the parameter it
drives (`PortSpec.param`) and, for modulation, the parameter that scales it
(`depthParam`). Layout turns each input into a row with that parameter's knob,
then gives every remaining parameter a knob-only row.

**Every number parameter is patchable.** `audio/patchable.ts` gives each
number parameter that no input drives a modulation input of its own, plus a
hidden depth parameter (`<param>.mod`, −1…1 of the parameter's range, so
negative depth inverts). The engine implements these generically: a depth
gain node summed into the parameter's AudioParam when the module exposes one
(`ModuleInstance.audioParams`, so modulation runs at audio rate), otherwise
the cable is sampled every 10 ms and base + cable is applied through
`setParam` (e.g. envelope times, sequencer tempo). Option parameters (waveform,
filter mode, octave) aren't patchable.

**Grey until it matters.** The visual language (`styles.css`, and `COLORS` in
`ui/signal.ts` for canvas-drawn UI) is neutral greys; colour is reserved for
the selection (blue) and for problems (amber warnings, red clipping). Signal
type is shown by plug shape and wire stroke, never by colour.

**Modules are data-driven.** A `ModuleDefinition` declares its ports and
parameters and has a `create()` returning a `ModuleInstance` (its input/output
AudioNodes, `setParam`, optional `onEvent`, `dispose`). The canvas renders any
module generically from its definition, so adding a module means adding one
file to `src/audio/modules/` and listing it in `modules/index.ts`.

**Two kinds of signal.** `audio` ports are Web Audio connections, used for both
sound and modulation (modulation inputs go through a gain node that sets the
depth, into an AudioParam). `note` ports carry `NoteEvent`s, timestamped in
AudioContext time; the engine routes them along note edges to each target's
`onEvent`. This is the seam sequencers plug into.

**Preview.** The engine has a main bus (fed by Output modules) and a preview
bus. With exactly one module selected, its first audio output is tapped onto
the preview bus and the main bus is ducked. Both buses pass through a limiter
before the speakers. Every module also shows a live scope of its output.

## Roadmap notes

- **Sequencing.** The Sequencer (`audio/modules/sequencer.ts`) uses a lookahead
  scheduler: a 25 ms timer emits every note due in the next 120 ms with its
  exact AudioContext time, through the same note ports Keys uses. Next steps: a
  shared transport/clock so several sequencers stay in sync, running the timer
  in a Worker (browsers throttle main-thread timers in background tabs, which
  would cause gaps), and longer patterns, velocity and ties.
- **Polyphony.** Today a patch is paraphonic at most: the Oscillator plays
  chords, but every note shares one filter, envelope and amp, so the notes of
  a chord can't be shaped separately. The likely route to full polyphony is to let a
  sub-patch (an "instrument") be instantiated once per voice, with a voice
  allocator distributing notes, so a user-built synth can be reused by
  sequencers as a single node.
- **WASM DSP.** Heavy processing belongs in AudioWorklet processors (see
  `worklets/noise.worklet.ts`). Compile the WASM module on the main thread, post
  it to the processor through its `port`, and instantiate it there. The dev
  server already sends COOP/COEP headers, so `SharedArrayBuffer` is available
  for lock-free ring buffers between threads; production hosting needs the same
  headers.
- **Exponential (1V/oct-style) modulation.** Cutoff and pitch modulation are
  currently linear in Hz. Octave-based modulation would sound more musical.
