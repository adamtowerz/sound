# Sound

A modular music workstation in the browser. You build instruments on an
infinite canvas by wiring modules together (oscillators, filters, envelopes and
so on); whatever reaches the **Output** module plays. Selecting a single module
solos it, so you hear exactly what that point in the patch produces.

```sh
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests (vitest)
npm run build      # typecheck + production build
```

In development the engine and patch store are on `window.sound` for poking at
from the console.

## Using it

- **Add modules** from the palette: click to drop one at the centre of the view,
  or drag it onto the canvas.
- **Wire** by dragging from an output (right) to an input (left). Teal ports
  carry audio; amber square ports carry note events. Only matching kinds connect.
  Inputs marked `∿` modulate a parameter (e.g. an LFO into a filter's cutoff).
- **Delete** the selection with Backspace/Delete. Double-click a slider's row
  to reset it.
- **Play** the Keys module with the mouse, or the `A W S E D F T G Y H U J K`
  row of your keyboard while it's selected.
- The patch is saved to localStorage automatically.

## Architecture

```
src/
  audio/            Framework-free audio engine
    types.ts        Module/port/param contracts
    modules/        One file per module type (definition + Web Audio implementation)
    worklets/       AudioWorklet processors (audio-thread DSP)
    graph.ts        Pure patch diffing and connection rules (unit tested)
    engine.ts       AudioContext owner; applies graph diffs, routes notes, preview bus
  store/            Zustand patch store (React Flow nodes/edges), persisted
    bindEngine.ts   Feeds store changes and selection into the engine
  ui/               React Flow canvas, generic module node, palette, controls
```

**The UI never touches Web Audio.** The store holds the patch as React Flow
nodes and edges. On every change, `bindEngine` reduces it to an `AudioGraph`
(module ids, types, params and port-to-port connections) and hands it to the
engine, which diffs it against what it has built and applies only the
difference: create/dispose modules, set changed params, connect/disconnect
edges. Dragging nodes around costs nothing audio-wise.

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
before the speakers.

## Roadmap notes

- **Sequencers / clock.** Add a transport (tempo, play/stop) to the engine
  and a lookahead scheduler (e.g. a ~25 ms timer scheduling ~100 ms ahead).
  Sequencer modules then emit `NoteEvent`s with future `time`s through the same
  note ports the Keys module uses. Modules already schedule at `event.time`.
- **Polyphony.** Today a patch is monophonic. The likely route is to let a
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
