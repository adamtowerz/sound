import type { ModuleDefinition } from '../types';

/**
 * Lets ticks through while OPEN is held: a clock in, the same clock out, but
 * only while a gate (any note source: an Arranger's lane, Keys, another
 * Sequencer) is on. Resets always pass, so whatever's behind it stays lined
 * up. With nothing in OPEN it's simply open.
 *
 * ON OPEN chooses what happens when the flow starts again: RESTART sends a
 * reset first, so what it drives plays from the top (like launching a clip);
 * RESUME doesn't, so it carries on where it paused (like unmuting).
 *
 * OPEN and CLK events are timestamped and can arrive ahead of time, so the
 * valve keeps a short history of opening and closing and judges each tick by
 * whether it was open at that tick's time.
 */
export const valve: ModuleDefinition = {
  type: 'valve',
  label: 'Valve',
  category: 'control',
  description: 'Passes ticks from CLK to OUT only while OPEN is held (resets always pass). ON OPEN: restart what it drives, or let it resume.',
  inputs: [
    { id: 'clock', label: 'Clk', kind: 'trigger' },
    { id: 'open', label: 'Open', kind: 'note' },
  ],
  outputs: [{ id: 'out', label: 'Out', kind: 'trigger' }],
  params: [{ id: 'entry', label: 'On open', type: 'enum', options: ['restart', 'resume'], default: 'restart' }],
  bypass: { out: 'clock' },
  create({ ctx, emit }, initial) {
    const p = { ...initial };
    let openPatched = false;
    /** Opening and closing, in time order: notes held on OPEN, after each event. */
    const changes: { time: number; held: number }[] = [];
    let held = 0;
    /** Whether the last tick that arrived was let through, to spot reopening. */
    let wasOpen = false;
    let lastTick: number | null = null;
    let passed = 0;

    const openAt = (time: number) => {
      if (!openPatched) return true;
      const last = changes.findLast((c) => c.time <= time + 1e-9);
      return (last?.held ?? 0) > 0;
    };

    return {
      inputs: {},
      outputs: {},
      setParam(id, value) {
        p[id] = value;
      },
      setPatched(inputs) {
        openPatched = inputs.has('open');
        if (!inputs.has('clock') && wasOpen) {
          emit('out', { type: 'stop', time: ctx.currentTime });
          wasOpen = false;
        }
        if (!openPatched) {
          changes.length = 0;
          held = 0;
        }
      },
      onEvent(port, event) {
        if (port === 'open') {
          if (event.type === 'noteOn') held++;
          else if (event.type === 'noteOff') held = Math.max(0, held - 1);
          else return;
          changes.push({ time: event.time, held });
          if (changes.length > 32) changes.splice(0, changes.length - 32);
          return;
        }
        if (port !== 'clock') return;
        if (event.type === 'reset') {
          emit('out', event);
          return;
        }
        if (event.type === 'stop') {
          if (wasOpen) emit('out', event);
          return;
        }
        if (event.type !== 'trigger') return;
        lastTick = event.time;
        const open = openAt(event.time);
        if (open && !wasOpen && p.entry === 'restart') emit('out', { type: 'reset', time: event.time });
        if (!open && wasOpen) emit('out', { type: 'stop', time: event.time });
        wasOpen = open;
        if (!open) return;
        passed++;
        emit('out', event);
      },
      getStatus() {
        const now = ctx.currentTime;
        const running = lastTick !== null && now - lastTick < 1;
        return { playing: running, values: { open: openAt(now) ? 1 : 0, passed } };
      },
      dispose() {},
    };
  },
};
