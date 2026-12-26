# Sound

A modular music workstation in the browser. You build instruments on an
infinite [tldraw](https://tldraw.dev) canvas by wiring modules together (oscillators, filters, envelopes and
so on); whatever reaches the **Output** module plays. Selecting a single module
or group solos it, so you hear exactly what that part of the patch produces.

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
- **Clip** cables together to route them as one: select them and press `C`
  over the spot (one cable is fine too, to steer it round something). Drag the
  clip to move the run; drag another cable by its middle onto it to add it; a
  run can go through several clips. `R` turns a clip, double-click names it,
  `⇧C` takes the selected cables out. Selecting a clip lights up its cables, and
  hovering shows what each one carries. Deleting a clip leaves its cables.
- **Right-click a module** for its own commands, above tldraw's usual ones:
  Clear pattern (Sequencer), Clear song (Arranger), and Reset knobs (every
  module; a pattern or song is kept).
- **Disable modules** from the same menu, one or a whole selection at once (and
  Enable to bring them back). Their headers go grey. A disabled module that
  works on a signal passes it through untouched (Filter, Amp, Delay, Reverb,
  either Compressor, Limiter, Rate, Valve); a Crossover sends it all out of MID.
  Anything that makes a signal, or decides what plays, goes quiet: Oscillator,
  Noise, LFO and Envelope put out 0, Clock, Keys, Sequencer and Arranger send
  nothing, and Output is silent. Sequencers and clocks keep
  counting while disabled, so they come back in time. A macro is disabled as
  one: its first input of each kind (sound, notes, clock) goes straight to its
  first output of that kind, and its other outputs go quiet.
- **Focus audio** on a module or group from its right-click menu to keep hearing it
  whatever you select. It gets a purple edge, and "Audio on" at the top right
  becomes "Audio focused"; click that to go to it. Unfocus audio, in the
  same menu, goes back to soloing what's selected.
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
- **Keep time** with the Clock: press Play on it. It sends a tick every
  sixteenth note at its tempo on CLK, with a reset just before the first, so
  one cable both steps and lines up whatever it drives (RESET also sends the
  reset alone). Everything that steps is clocked from it, so it all stays in
  time.
- **Move an oscillator's pitch** with a cable into PITCH MOD; its knob is how far,
  in Hz, and is dimmed while there's no cable for it to act on. An envelope makes
  a drop (a kick drum), a slow LFO vibrato, another oscillator FM synthesis.
- **Watch an oscillator's pitch** under its waveform: the last second and a half,
  one line per note, including what cables into PITCH MOD and DETUNE are doing to it.
  Modulation too fast to follow is shaded over the range it covers.
- **Sequence** melodies and chords with the Sequencer (patch a Clock's CLK
  into it): click a cell to add a note to that step (several in one
  step play together as a chord), dragging right to hold it for longer. Drag a
  note's right edge to change its length (past step 16 it wraps into the next
  loop), click it to remove it, Shift-drag to paint a run of one-step notes.
  Gate is how much of its last step a note sounds for.
  A Sequencer holds one pattern and plays a step per tick on CLK;
  a reset (with the ticks on CLK, or anything into RESET, e.g. another
  Sequencer's END) sends it back to step 1, and END fires each time its loop
  comes round.
- **Change a clock's rate** with Rate, on the cable between a clock and what
  it drives: ticks out = ticks in × MULT ÷ DIV (÷16 for bars, ×2 for double
  time, 3:2 for triplets), SWING delays every second tick, SHIFT moves which
  input tick a division lands on. Resets pass through. The Oscillator is paraphonic, so chords sound through one
  patch: up to 6 voices, sharing the filter, envelope and amp after it.
- **Arrange** a song with several Sequencers and an Arranger in front of
  them. Patch a Clock into the Arranger and its lanes, A–D, into the
  Sequencers' CLK. The Arranger steps through a song, STEP LENGTH ticks per
  step (16: a bar), and passes its clock to the lanes each step picks: one
  sequence, several at once (a chord of sequences) or none (silence). Click
  cells to toggle lanes, drag to paint; LENGTH sets where the song loops.
  Resets pass down every lane, and ON SWITCH chooses whether a sequencer
  coming back in RESTARTs from its top or RESUMEs where it paused.
- **Compress** with the Compressor: above THRESHOLD, RATIO dB in becomes 1 dB
  out (soft knee), over ATTACK and RELEASE. Patch a signal into SIDE and it
  listens to that instead (a kick ducking a pad); GR puts out how far it's
  turning down, 0–1, to modulate anything else. Its band shows level
  over the last few seconds against the threshold, with the part being turned
  down highlighted; below, the curve with the signal's live position, and the
  settings in words. Makeup gain: an Amp after it.
- **Bring up quiet parts** with the Upward compressor, the Compressor's
  opposite: below THRESHOLD, every RATIO dB further down comes out as 1 dB (up
  to 24 dB louder; silence is left alone). LIFT puts out how far it's turning up.
- **Limit** with the Limiter: nothing gets out above CEILING. It hears peaks
  LOOK-AHEAD early (and runs that much late), so it eases down before they
  arrive, and comes back up over RELEASE. To make something louder, turn it up
  with an Amp before it. Highlighted in its band: what it's taking off.
- **Split into bands** with the Crossover: LOW, MID and HIGH, divided at two
  frequencies. Patched back into one input, untouched bands add up to the sound
  that went in. For multiband compression put a Compressor on each: the
  *Multiband compressor* patch is that, with makeup gain and a Limiter.
- **Group** selected modules with ⌘G, to select, move, copy, disable or delete
  them as one. Click a module in a group again to select just that module; knobs
  work straight away. Cables and clips between them go along. Grouping changes
  nothing about the sound; selecting a group solos all the sound that leaves it.
  ⌘G on a group, or ⇧⌘G, ungroups it. A group's label stays the
  same size at any zoom: click it to select the group, drag it to move it, and
  double-click it to give the group a name and one of 28 hues.
- **Make a macro**, one node with a patch inside: select some modules and
  choose *Turn into macro* (right-click, or ⌥⌘G). Its sockets are worked out from
  the cables that crossed the edge of the selection, and it sounds the same.
  Or start from *New macro* in the palette. Click a macro's picture to open it
  (Esc closes); its header drags and selects it like any module. Inside, the
  palette also has the nodes that make up its interface: *Audio*, *Notes* and
  *Clock in* and *out*, and *Control in*, which is a knob with a modulation
  socket. They appear on the macro in the order they're in from top to bottom,
  under the names you give them. A control's knob resets to wherever it was
  last set from inside. Macros can hold macros, and each copy is its own.
- **OTT** is a macro in the palette: extreme three-band compression, upward and
  downward. DEPTH is how much of it; LOW, MID and HIGH are the bands' gains,
  with unity half way. Open it to see how it's made, or change it.
- **Add space** with the Reverb: SIZE is how big the room is (tiny rings like a
  pipe), DECAY how long the tail takes to fade by 60 dB, DAMP the frequency
  above which it fades sooner. Its output is stereo. Its band shows how a click
  would fade, lows and highs separately.
- **Start from a patch** in the palette: *First song* (what a new document
  opens with) or *Supersaw song* (saw chords pumping around a kick, bass, lead,
  hat, reverb), or *Multiband compressor*, a part to patch into your own.
  It's added below whatever's on the canvas; press Play on its
  Clock.
- **Gate any clock** with a Valve: it passes ticks from CLK to OUT only while
  a note is held on OPEN (an Arranger-style gate, Keys, another sequencer's
  notes), with the same restart/resume choice. Resets always pass.
- The document is saved in the browser (IndexedDB) automatically.

## Design rules

- **One job per module.** A module that does two things is two modules.
- **Maximally expressive.** Every control should allow everything its model
  can mean, even uses nobody has asked for yet: every number parameter is
  patchable, a sequencer step can hold a chord, an arranger step any set of
  sequences (including none).
- **Grey until it matters.** Colour only for selection and problems.
- **Sentence case everywhere.** No all-caps labels, buttons or readouts;
  acronyms (LFO, CV, ADSR) and note names keep their capitals.

## Architecture

```
src/
  audio/            Framework-free audio engine
    types.ts        Module/port/param contracts
    modules/        One file per module type (definition + Web Audio implementation)
    worklets/       AudioWorklet processors (audio-thread DSP)
    graph.ts        Pure patch diffing and connection rules (unit tested)
    compile.ts      Flattens macros into the one graph the engine builds (pure, unit tested)
    engine.ts       AudioContext owner; applies graph diffs, routes notes, preview bus
  canvas/           tldraw integration
    ModuleShapeUtil A `module` shape: renders any module from its definition
    WireShapeUtil   A `wire` shape: bezier between two ports, draggable ends
    WireBindingUtil Binds each wire end to a port on a module
    PointingPort    Select-tool state for dragging a new wire out of a port
    ClipShapeUtil   A `clip` shape: holds a bundle of wires at a fixed pitch
    clips.ts        Which wires run through which clips, and their routes
    cable.ts        Cable geometry: paths and clip slots (pure, unit tested)
    macros.ts       What a macro looks like from outside: sockets, layout, miniature
    groups.ts       Groups of modules, and which group each cable belongs to
    groupLook.ts    Groups' colors, and where their frames and labels go (unit tested)
    makeMacro.ts    Turning a selection into a macro
    openMacros.ts   Open macros, and saving what's done in them
    builtInMacros.ts The macros in the palette
    patches.ts      Ready-made patches, and adding one to the canvas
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

**Macros are compiled away.** A macro is a module shape whose `macro` prop holds
the records of its own canvas, so undo, copying and saving need nothing special.
`compile.ts` flattens the document into one graph before the engine sees it: a
macro's modules get ids that start with its own (`macro/module`), and a socket's
id is the id of the interface node behind it. Notes and ticks are routed straight
past interface nodes, so they arrive in the same order as without the macro. An
open macro is a second tldraw editor over the first, which saves into the
macro's prop once a frame while you edit; all of that is one undo step outside.
Only the canvas on top animates.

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

**A frame costs what's on screen.** Everything that animates goes through one
loop (`ui/frames.ts`, `useFrame`), which skips shapes tldraw has culled and,
with many modules in view, lets them take turns so the canvas keeps moving at
full speed. Each signal is read once per frame however many displays follow it
(`ui/signal.ts`). Moving parts are written straight to the page, not through
React state, and only when they'd look different. Knobs are SVG without
`opacity` or `transform` on their parts, and only data bands are canvases:
both are about the number of layers the browser has to sort.

**Modules are data-driven.** A `ModuleDefinition` declares its ports and
parameters and has a `create()` returning a `ModuleInstance` (its input/output
AudioNodes, `setParam`, optional `onEvent`, `dispose`). The canvas renders any
module generically from its definition, so adding a module means adding one
file to `src/audio/modules/` and listing it in `modules/index.ts`.

**Disabling is the engine's job.** A module only says which input stands in for
each output (`ModuleDefinition.bypass`); outputs it doesn't list go quiet. The
engine keeps the module running behind a switch (`Switches` in `engine.ts`):
audio is crossfaded, and events are held back or forwarded. A macro's insides
are left running too: `compile.ts` switches it at its outputs.

**Three kinds of signal.** `audio` ports are Web Audio connections, used for
both sound and modulation (modulation inputs go through a gain node that sets
the depth, into an AudioParam). `note` ports carry note on/off events and
`trigger` ports carry timing events (ticks, and on the same cable resets, which
realign a module, and stops, which say no more ticks are coming so held notes
can end), both
timestamped in AudioContext time; the engine routes them along their wires to
each target's `onEvent`.

**Time is a signal.** Only the Clock keeps time: a lookahead scheduler (a
25 ms timer emitting every tick due in the next 120 ms with its exact time).
Everything that steps is driven by its ticks, so a song is a patch: a Clock
feeding an Arranger that routes its ticks to one Sequencer at a time. Each
module does one job (keep time, choose, play a pattern). Where one module's
events feed another's, the upstream one should react first:
`graph.ts`'s `eventRanks` ranks modules by how far their events reach, and
the engine delivers every event to higher-ranked targets first.

**Preview.** The engine has a main bus (fed by Output modules) and a preview
bus. With exactly one module or group selected, what it puts out is tapped onto
the preview bus and the main bus is ducked. For a module that's its first audio
output. Macros and groups aren't in the graph, so `compile.ts` lists what to tap
for each: a macro's first audio output, and for a group every sound that leaves
it, any Output in it, or failing those whatever is left unplugged. Both buses pass through a limiter
before the speakers. What has audio focus (`src/canvas/audioFocus.ts`) is
previewed instead of what's selected, until it's unfocused or deleted. Every module also shows a live scope of its output.

## Roadmap notes

- **Sequencing.** Next steps: running the Clock's timer in a Worker (browsers
  throttle main-thread timers in background tabs, which would cause gaps);
  logic modules so gates can decide what plays (a sequential switch, counters,
  probability and conditions on steps); a stepped CV output on the Sequencer
  for addressing other modules; and longer patterns, velocity and ties.
- **Polyphony.** Today a patch is paraphonic at most: the Oscillator plays
  chords, but every note shares one filter, envelope and amp, so the notes of
  a chord can't be shaped separately. The likely route to full polyphony is to let a
  sub-patch (an "instrument") be instantiated once per voice, with a voice
  allocator distributing notes, so a user-built synth can be reused by
  sequencers as a single node.
- **Audio-thread DSP.** The Compressor's and Reverb's DSP (`audio/dsp/`) are
  plain classes run by AudioWorklets (`audio/worklets/`), so they
  are unit tested without Web Audio; that's the pattern for new processors.
- **WASM DSP.** Heavy processing belongs in AudioWorklet processors (see
  `worklets/noise.worklet.ts`). Compile the WASM module on the main thread, post
  it to the processor through its `port`, and instantiate it there. The dev
  server already sends COOP/COEP headers, so `SharedArrayBuffer` is available
  for lock-free ring buffers between threads; production hosting needs the same
  headers.
- **Exponential (1V/oct-style) modulation.** Cutoff and pitch modulation are
  currently linear in Hz. Octave-based modulation would sound more musical.
