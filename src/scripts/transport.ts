// One transport for the whole site: it owns the sound setting, the clock and whatever is
// playing. Pieces, rows and the bar talk to it; nothing else starts sound.
import type { Engine } from './drums';

export type Drum = 'kick' | 'snare' | 'hat' | 'open' | 'tom' | 'crash' | 'ride' | 'stick';
export type Piece = Drum | 'guitar';
/** What the engine can play: a drum, or a guitar note from the riff (see parse-riff.ts). */
export type Sound = Drum | `g${number}.${string}`;
export type Hit = [sound: Sound, velocity: number];

export interface Track {
  id: string;
  /** "groove", "OMEN": completes "Play …" and, unless `now` says more, "Now playing: …". */
  name: string;
  now?: string;
  /** Read out after "Playing ". */
  announce: string;
  steps: Hit[][];
  /** Seconds per step. */
  step: number;
  loop: boolean;
  /** Playback stops when this leaves the screen. */
  root?: Element | null;
  /** Moves the playhead; -1 clears it. */
  onStep?: (i: number) => void;
}

// Tempo and riff come from src/data/riff.ts, parsed at build time into the player's markup.
const bar = document.querySelector<HTMLElement>('[data-riff]')!;
export const BEAT = 60 / Number(bar.dataset.bpm);
export const SIXTEENTH = BEAT / 4;
export const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

const pieceOf = (s: Sound): Piece => (/^g\d/.test(s) ? 'guitar' : (s as Drum));
const sounds = (t?: Track) => [...new Set(t?.steps.flat().map(([s]) => s))];

const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
export const remember = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };
export const recall = read;

const bus = new EventTarget();
interface Events {
  /** A piece was struck, by hand or by a track. */
  hit: { piece: Piece; vel: number };
  /** Sound was wanted but couldn't be heard. */
  silent: { why: 'off' | 'unavailable' };
  tuning: { piece: Piece; on: boolean };
  change: undefined;
  beat: undefined;
  say: string;
}
export const on = <K extends keyof Events>(type: K, fn: (d: Events[K]) => void) =>
  bus.addEventListener(type, (e) => fn((e as CustomEvent).detail));
const emit = <K extends keyof Events>(type: K, detail?: Events[K]) => bus.dispatchEvent(new CustomEvent(type, { detail }));

export const tracks = new Map<string, Track>();
export const state = { sound: read('sound') !== 'off', selected: 'groove', playing: null as string | null, loading: false, broken: false };

// ---------- Audio ----------
let ctx: AudioContext | undefined;
let master: GainNode | undefined;
let engine: Engine | undefined;
let booting: Promise<Engine> | undefined;

/** Must be called from a user gesture. The context is created before any await, as iOS needs. */
function wake(): Promise<Engine> {
  if (!window.AudioContext) return Promise.reject(new Error('no Web Audio'));
  try {
    ctx ??= new AudioContext({ latencyHint: 'interactive' });
    master ??= ctx.createGain();
    master.gain.value = state.sound ? 1 : 0;
    master.connect(ctx.destination);
  } catch (err) {
    return Promise.reject(err);
  }
  const running = ctx.state === 'running' ? Promise.resolve() : ctx.resume();
  booting ??= import('./drums').then((m) => (engine = m.create(ctx!, master!)));
  booting.catch(() => { booting = undefined; }); // e.g. offline: try again on the next hit
  const tooLong = new Promise<never>((_, no) => setTimeout(no, 4000, new Error('audio did not start')));
  return Promise.race([Promise.all([booting, running]).then(([e]) => { state.broken = false; return e; }), tooLong]);
}

function noSound() {
  state.broken = true;
  emit('silent', { why: 'unavailable' });
  emit('change');
}

export function setSound(want: boolean) {
  state.sound = want;
  remember('sound', want ? 'on' : 'off');
  if (master && ctx) master.gain.setTargetAtTime(want ? 1 : 0, ctx.currentTime, 0.01);
  emit('change');
  if (want) {
    const gen = run;
    wake().then((e) => e.load(...sounds(tracks.get(state.playing ?? '')))).then(() => { if (gen === run) anchor(); }).catch(noSound);
  }
}

/** True once sound is on and running: hits that no one asked for (scrolling) play only then. */
export const audible = () => state.sound && !!engine && ctx?.state === 'running';

/** One hit, now. Shown straight away; heard as soon as the piece is tuned. The guitar plays the whole riff. */
export function hit(piece: Piece, vel = 0.9) {
  if (piece === 'guitar') return toggle('riff');
  emit('hit', { piece, vel });
  if (!state.sound) return void emit('silent', { why: 'off' });
  if (engine?.has(piece) && ctx?.state === 'running') return engine.play(piece, vel, ctx.currentTime);
  emit('tuning', { piece, on: true });
  wake()
    .then(async (e) => {
      await e.load(piece);
      e.play(piece, vel, ctx!.currentTime);
      void e.load('kick', 'snare', 'hat', 'open', 'tom', 'crash', 'ride');
    })
    .catch(noSound)
    .finally(() => emit('tuning', { piece, on: false }));
}

// ---------- Sequencer ----------
// Everything that plays shares this clock: the audio clock once there is sound (so nothing can
// drift), the page clock while silent. `offset` joins the two without a jump.
let offset: number | null = null;
const clock = () => (offset !== null && ctx ? ctx.currentTime - offset : performance.now() / 1000);
let run = 0, timer = 0, frame = 0, t0 = 0, next = 0;
let out: GainNode | undefined;
let shown: { at: number; i: number }[] = [];
let seen = false;
let watcher: IntersectionObserver | undefined;

function anchor() {
  if (!state.playing || !ctx || !engine || ctx.state !== 'running') return;
  out ??= engine.bus();
  offset ??= ctx.currentTime - clock();
}

function halt() {
  run++;
  clearInterval(timer);
  cancelAnimationFrame(frame);
  watcher?.disconnect();
  if (out && ctx) {
    const old = out;
    old.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
    setTimeout(() => old.disconnect(), 400);
  }
  out = undefined;
  offset = null;
  shown = [];
  const was = state.playing ? tracks.get(state.playing) : undefined;
  state.playing = null;
  state.loading = false;
  was?.onStep?.(-1);
  return was;
}

export function stop() {
  if (!halt()) return;
  emit('change');
  emit('say', 'Stopped');
}

export function select(id: string) {
  if (!tracks.has(id)) return;
  state.selected = id;
  emit('change');
}

/** `keep` leaves the player's own choice alone. */
export function play(id: string, keep = false) {
  const track = tracks.get(id);
  if (!track) return;
  halt();
  const gen = run;
  state.playing = id;
  if (!keep) state.selected = id;
  emit('say', `Playing ${track.announce}${state.sound ? '' : '. Sound is off'}`);

  const start = () => {
    if (gen !== run) return;
    state.loading = false;
    emit('change');
    t0 = clock() + 0.08;
    next = 0;
    anchor();
    const total = track.steps.length;
    const pump = () => {
      while (t0 + next * track.step < clock() + 0.12) {
        if (!track.loop && next >= total) {
          if (clock() > t0 + (total + 1) * track.step) stop();
          return;
        }
        const at = t0 + next * track.step;
        if (offset !== null && engine && ctx) {
          for (const [s, v] of track.steps[next % total]!) engine.play(s, v, Math.max(ctx.currentTime, at + offset), out);
        }
        shown.push({ at, i: next++ });
      }
    };
    const draw = () => {
      while (shown.length && shown[0]!.at <= clock()) {
        const { i, at } = shown.shift()!;
        for (const [s, vel] of track.steps[i % total]!) emit('hit', { piece: pieceOf(s), vel });
        track.onStep?.(i % total);
        if (Math.floor((at - t0) / BEAT + 0.001) !== Math.floor((at - t0 - track.step) / BEAT + 0.001)) emit('beat');
      }
      frame = requestAnimationFrame(draw);
    };
    pump();
    timer = window.setInterval(pump, 25);
    frame = requestAnimationFrame(draw);
  };

  // Stop once the track's section has been on screen and then leaves it.
  if (track.root) {
    seen = false;
    watcher = new IntersectionObserver(([e]) => {
      if (e!.isIntersecting) seen = true;
      else if (seen && gen === run) stop();
    });
    watcher.observe(track.root);
  }

  if (!state.sound) {
    emit('silent', { why: 'off' });
    return start();
  }
  const need = sounds(track);
  if (engine && ctx?.state === 'running' && need.every((s) => engine!.has(s))) return start();
  state.loading = true;
  emit('change');
  wake().then((e) => e.load(...need)).catch(noSound).then(start);
}

export const toggle = (id: string) => (state.playing === id ? stop() : play(id, id === 'riff'));

/** Four stick clicks for the contact form; resolves after the last one. */
export async function countIn(show: (n: number) => void) {
  if (calm) return;
  halt();
  emit('change');
  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  // If the sticks aren't ready almost at once, count in silently: the email matters more.
  if (state.sound) await Promise.race([wake().then((e) => e.load('stick')).catch(() => {}), sleep(250)]);
  if (state.sound && engine?.has('stick') && ctx) {
    for (let n = 0; n < 4; n++) engine.play('stick', n ? 0.8 : 1, ctx.currentTime + n * 0.18);
  }
  for (let n = 1; n <= 4; n++) {
    show(n);
    await sleep(180);
  }
}

document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
addEventListener('pagehide', stop);

// ---------- Tracks every page has ----------
// An original two-bar half-time rock beat: one big backbeat per bar, open hats on the way to it.
const drums: Hit[][] = Array.from({ length: 32 }, (_, i) => (i % 2 ? [] : [['hat', i % 4 ? 0.4 : 0.7]]));
for (const i of [6, 14, 22]) drums[i] = [['open', 0.7]];
const add = (s: Sound, v: number, ...at: number[]) => at.forEach((i) => drums[i]!.push([s, v]));
add('kick', 1, 0, 3, 11, 16, 18, 21, 27);
add('kick', 0.7, 14);
add('snare', 1, 8, 24);
add('snare', 0.25, 13, 23);
add('crash', 0.65, 0);
drums[28] = [['tom', 0.6]];
drums[30] = [['tom', 0.75]];
add('snare', 0.7, 31);

const notes = JSON.parse(bar.dataset.riff!) as Sound[][];
const riff = notes.map((step) => step.map((s): Hit => [s, 0.9]));

export const MODES = { drums: 'Drums', guitar: 'Guitar', both: 'Both' };
export type Mode = keyof typeof MODES;
const saved = read('groove');
export let mode: Mode = saved === 'guitar' || saved === 'both' ? saved : 'drums';

// The same number of steps in every mode, so the switch can be flipped mid-bar. An odd number
// of riff bars goes round twice to meet the two-bar beat.
const length = riff.length * (riff.length % 32 ? 2 : 1);
const mixed = () => ({
  now: `Groove · ${MODES[mode]}`,
  announce: `groove, ${mode === 'both' ? 'drums and guitar' : mode}`,
  steps: Array.from({ length }, (_, i) => [...(mode === 'guitar' ? [] : drums[i % 32]!), ...(mode === 'drums' ? [] : riff[i % riff.length]!)]),
});
const kit = document.querySelector('[data-kit]');
const groove: Track = { id: 'groove', name: 'groove', step: SIXTEENTH, loop: true, root: kit, ...mixed() };
tracks.set('groove', groove);
tracks.set('riff', { id: 'riff', name: 'riff', now: 'Guitar riff', announce: 'the guitar riff', steps: riff, step: SIXTEENTH, loop: false, root: kit });

export async function setMode(m: Mode) {
  mode = m;
  remember('groove', m);
  const next = mixed();
  state.selected = 'groove';
  emit('change');
  // While it plays, the new part joins on the next sixteenth after its notes are ready.
  if (state.playing === 'groove' && state.sound) await wake().then((e) => e.load(...sounds({ ...groove, ...next }))).catch(() => {});
  if (mode !== m) return;
  Object.assign(groove, next);
  emit('change');
  if (state.playing === 'groove') emit('say', `Playing ${groove.announce}`);
}

/** Wires every [data-play="<track id>"] button: "Play …" ⇄ "Stop". */
export function bindButtons() {
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-play]')) {
    const idle = b.innerHTML;
    let live = false;
    b.addEventListener('click', () => toggle(b.dataset.play!));
    on('change', () => {
      const now = state.playing === b.dataset.play;
      b.setAttribute('aria-pressed', String(now));
      if (now === live) return;
      live = now;
      if (now) b.querySelector('[data-label]')!.textContent = 'Stop';
      else b.innerHTML = idle;
    });
  }
}
