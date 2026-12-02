// The drum kit and the guitar notes, synthesised once into buffers. Loaded only on the first hit
// or play, so it costs nothing until someone wants sound.
import type { Drum, Sound } from './transport';

const TAU = Math.PI * 2;

/** RBJ biquad, run in place. */
function filter(x: Float32Array, sr: number, type: 'lp' | 'hp' | 'bp', f: number, q = 0.707) {
  const w = (TAU * Math.min(f, sr * 0.45)) / sr;
  const c = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al;
  const k = type === 'lp' ? (1 - c) / 2 : type === 'hp' ? (1 + c) / 2 : al;
  const b0 = k / a0, b1 = (type === 'lp' ? 2 * k : type === 'hp' ? -2 * k : 0) / a0, b2 = (type === 'bp' ? -k : k) / a0;
  const a1 = (-2 * c) / a0, a2 = (1 - al) / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i]!;
    const y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = v; y2 = y1; y1 = y;
    x[i] = y;
  }
  return x;
}

const noise = (n: number) => Float32Array.from({ length: n }, () => Math.random() * 2 - 1);

function normalise(x: Float32Array, peak = 0.95) {
  let m = 1e-6;
  for (const v of x) m = Math.max(m, Math.abs(v));
  // A short fade at the end so no buffer stops with a click.
  const fade = Math.min(800, x.length);
  for (let i = 0; i < x.length; i++) x[i] = (x[i]! * peak * Math.min(1, (x.length - i) / fade)) / m;
  return x;
}

/** A struck membrane: modes that start sharp and settle, like a real head. */
function skin(sr: number, len: number, modes: [f: number, amp: number, decay: number][], bend: number, bendRate: number) {
  const x = new Float32Array(Math.floor(sr * len));
  for (const [f, amp, decay] of modes) {
    let ph = 0;
    for (let i = 0; i < x.length; i++) {
      const t = i / sr;
      ph += (TAU * f * (1 + bend * Math.exp(-t * bendRate))) / sr;
      x[i]! += Math.sin(ph) * amp * Math.exp(-t * decay);
    }
  }
  return x;
}

/** A cymbal: dozens of unrelated partials that die at their own speed, under a noise wash. */
function cymbal(sr: number, o: { len: number; lo: number; hi: number; n: number; decay: number; wash: number; washDecay: number; hp: number; bloom?: number }) {
  const N = Math.floor(sr * o.len);
  const x = filter(noise(N), sr, 'hp', o.hp * 1.4);
  for (let i = 0; i < N; i++) {
    const t = i / sr;
    x[i]! *= o.wash * Math.exp(-t * o.washDecay) * (o.bloom ? 1 - 0.6 * Math.exp(-t * o.bloom) : 1);
  }
  for (let p = 0; p < o.n; p++) {
    const f = o.lo * (o.hi / o.lo) ** ((p + Math.random()) / o.n);
    const amp = (0.4 + Math.random() * 0.6) / Math.sqrt(o.n);
    const damp = Math.exp(-(o.decay * (0.5 + f / o.hi + Math.random() * 0.5)) / sr);
    const k = 2 * Math.cos((TAU * f) / sr) * damp, d2 = damp * damp;
    let y1 = Math.sin((-TAU * f) / sr), y2 = Math.sin((-2 * TAU * f) / sr);
    for (let i = 0; i < N; i++) {
      const y = k * y1 - d2 * y2;
      y2 = y1; y1 = y;
      x[i]! += y * amp;
    }
  }
  return filter(x, sr, 'hp', o.hp);
}

/** Karplus–Strong: a burst of noise circulating in a damped delay line. A palm mute damps it hard. */
function pluck(sr: number, freq: number, dur: number, muted: boolean) {
  const out = new Float32Array(Math.floor(sr * (dur + 0.06)));
  const period = sr / freq - 0.5;
  const size = Math.floor(period), frac = period - size;
  const line = filter(noise(size + 1), sr, 'lp', muted ? 1500 : 3200);
  const damp = muted ? 0.488 : 0.4985;
  let i = 0, prev = 0;
  for (let n = 0; n < out.length; n++) {
    const a = line[i]!, b = line[(i + 1) % (size + 1)]!;
    const v = a + (b - a) * (1 - frac);
    out[n] = v * Math.min(1, (out.length - n) / (sr * 0.03)) * (muted ? Math.exp((-n / sr) * 9) : 1);
    line[i] = (v + prev) * damp;
    prev = v;
    i = (i + 1) % (size + 1);
  }
  return out;
}

/** "g<midi>.<ms>.<muted>" from the riff, through a light drive and a small speaker. */
function guitar(sr: number, id: string) {
  const [midi, ms, muted] = id.slice(1).split('.').map(Number) as [number, number, number];
  const x = normalise(pluck(sr, 440 * 2 ** ((midi - 69) / 12), ms / 1000, !!muted), 1);
  for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i]! * 5);
  filter(x, sr, 'hp', 95);
  filter(x, sr, 'lp', muted ? 2400 : 3600);
  return filter(x, sr, 'lp', 4800);
}

const mix = (a: Float32Array, b: Float32Array, gain: number, decay: number, sr: number) => {
  for (let i = 0; i < Math.min(a.length, b.length); i++) a[i]! += b[i]! * gain * Math.exp((-i / sr) * decay);
  return a;
};

const MAKE: Record<Drum, (sr: number) => Float32Array> = {
  kick(sr) {
    const x = skin(sr, 0.6, [[49, 1, 7], [84, 0.3, 14], [148, 0.3, 24]], 2.2, 42);
    mix(x, filter(noise(x.length), sr, 'bp', 3400, 0.8), 1.1, 190, sr);
    mix(x, filter(noise(x.length), sr, 'lp', 300), 0.5, 28, sr);
    for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i]! * 1.7);
    return x;
  },
  snare(sr) {
    const x = skin(sr, 0.42, [[188, 0.8, 19], [286, 0.45, 24], [420, 0.22, 32]], 0.35, 60);
    mix(x, filter(filter(noise(x.length), sr, 'hp', 1500), sr, 'lp', 9500), 0.75, 15, sr);
    mix(x, filter(noise(x.length), sr, 'bp', 2600, 0.6), 1.5, 85, sr);
    for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i]! * 1.3);
    return x;
  },
  tom(sr) {
    const x = skin(sr, 0.8, [[108, 1, 6.5], [172, 0.4, 11], [231, 0.2, 15]], 0.4, 22);
    return mix(x, filter(noise(x.length), sr, 'bp', 1500, 0.7), 0.7, 75, sr);
  },
  hat: (sr) => cymbal(sr, { len: 0.16, lo: 3100, hi: 12500, n: 30, decay: 36, wash: 0.9, washDecay: 42, hp: 5200 }),
  open: (sr) => cymbal(sr, { len: 0.9, lo: 2900, hi: 12500, n: 34, decay: 5, wash: 0.75, washDecay: 5.5, hp: 4600 }),
  crash: (sr) => cymbal(sr, { len: 2.8, lo: 420, hi: 11000, n: 56, decay: 1.9, wash: 0.8, washDecay: 2.3, hp: 600, bloom: 60 }),
  ride(sr) {
    const x = cymbal(sr, { len: 2.2, lo: 520, hi: 9500, n: 48, decay: 2.2, wash: 0.16, washDecay: 2.6, hp: 700 });
    mix(x, skin(sr, 0.7, [[2870, 0.5, 8], [4310, 0.35, 11], [5630, 0.2, 14]], 0, 1), 0.8, 0, sr);
    return mix(x, filter(noise(x.length), sr, 'hp', 5000), 0.7, 170, sr);
  },
  stick(sr) {
    const x = skin(sr, 0.09, [[2350, 1, 85], [3720, 0.6, 120]], 0, 1);
    return mix(x, filter(noise(x.length), sr, 'hp', 2500), 0.5, 260, sr);
  },
};

const LEVEL: Record<Drum | 'guitar', number> = { kick: 1, snare: 0.95, tom: 1, hat: 0.75, open: 0.6, crash: 0.65, ride: 0.7, stick: 1.3, guitar: 0.45 };
const PAN: Record<Drum | 'guitar', number> = { kick: 0, snare: 0.2, tom: 0.05, hat: 0.4, open: 0.4, crash: 0.3, ride: -0.4, stick: 0, guitar: -0.3 };

export interface Engine {
  has(s: Sound): boolean;
  load(...sounds: Sound[]): Promise<void>;
  play(s: Sound, vel: number, when: number, out?: AudioNode): void;
  bus(): GainNode;
}

export function create(ctx: AudioContext, master: GainNode): Engine {
  const sr = ctx.sampleRate;
  const buffers = new Map<Sound, AudioBuffer>();
  const input = ctx.createGain();
  input.gain.value = 0.85; // headroom for drums and guitar together
  const glue = ctx.createDynamicsCompressor();
  glue.threshold.value = -14;
  glue.ratio.value = 3;
  glue.attack.value = 0.004;
  glue.release.value = 0.12;
  input.connect(glue).connect(master);

  // A small dark room, so the kit doesn't sound pasted on.
  const N = Math.floor(sr * 0.5);
  const ir = ctx.createBuffer(2, N, sr);
  for (const ch of [0, 1]) {
    const r = filter(noise(N), sr, 'lp', 5200);
    for (let i = 0; i < N; i++) r[i]! *= Math.exp((-i / sr) * 11);
    ir.copyToChannel(r as Float32Array<ArrayBuffer>, ch);
  }
  const room = ctx.createConvolver();
  const send = ctx.createGain();
  room.buffer = ir;
  send.gain.value = 0.14;
  input.connect(room).connect(send).connect(glue);

  let ringing: GainNode | null = null;
  return {
    has: (s) => buffers.has(s),
    async load(...sounds) {
      for (const s of sounds) {
        if (buffers.has(s)) continue;
        const data = normalise(s in MAKE ? MAKE[s as Drum](sr) : guitar(sr, s));
        const b = ctx.createBuffer(1, data.length, sr);
        b.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
        buffers.set(s, b);
        await new Promise((r) => setTimeout(r)); // stay responsive between sounds
      }
    },
    play(s, vel, when, out = input) {
      const p = s in MAKE ? (s as Drum) : 'guitar';
      const buffer = buffers.get(s);
      if (!buffer) return;
      const src = ctx.createBufferSource();
      const gain = ctx.createGain();
      const tone = ctx.createBiquadFilter();
      const pan = ctx.createStereoPanner();
      src.buffer = buffer;
      // No two hits are alike: a touch of pitch drift, and soft hits are darker.
      if (p !== 'guitar') src.playbackRate.value = 0.985 + Math.random() * 0.03;
      gain.gain.value = LEVEL[p] * vel ** 1.4;
      tone.type = 'lowpass';
      tone.frequency.value = p === 'guitar' ? 20000 : 3500 + 16500 * vel;
      pan.pan.value = PAN[p];
      src.connect(tone).connect(gain).connect(pan).connect(out);
      src.start(when);
      // Closing the hats chokes the open ones.
      if (p === 'hat' || p === 'open') {
        ringing?.gain.setTargetAtTime(0, Math.max(when, ctx.currentTime), 0.015);
        ringing = p === 'open' ? gain : null;
      }
    },
    bus() {
      const g = ctx.createGain();
      g.connect(input);
      return g;
    },
  };
}
