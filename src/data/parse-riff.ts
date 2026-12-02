// Turns the TAB in riff.ts into steps for the player. Runs at build time only, so a typo
// fails the build with its place in the file and no parser ships to the browser.
export interface Riff { bpm: number; tuning: string; tab: string }

const NAMES = ['e', 'B', 'G', 'D', 'A', 'E'];
const STANDARD = [64, 59, 55, 50, 45, 40];
const PITCH: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** One entry per 16th; each note is a sound id, "g<midi>.<milliseconds>.<1 if palm-muted>". */
export function parseRiff({ bpm, tuning, tab }: Riff, source: string): string[][] {
  const file = source.replace(/\r\n/g, '\n');
  const start = file.indexOf(tab);
  /** `at` counts from the start of `tab`, or is a word to point at. */
  const fail = (at: number | string, message: string): never => {
    const offset = typeof at === 'string' ? Math.max(0, file.indexOf(at)) : start + at;
    const before = file.slice(0, offset).split('\n');
    throw new Error(`src/data/riff.ts, line ${before.length}, column ${before.at(-1)!.length + 1}: ${message}`);
  };

  if (!(bpm >= 40 && bpm <= 240)) fail('bpm:', `bpm must be 40 to 240, not ${bpm}`);
  const strings = tuning.trim().split(/\s+/).reverse();
  if (strings.length !== 6) fail('tuning:', `tuning needs 6 strings from low to high, found ${strings.length}`);
  // Each open string is the named note closest to standard tuning.
  const open = strings.map((name, i) => {
    const m = /^([A-G])([#b]?)$/.exec(name);
    if (!m) return fail('tuning:', `"${name}" is not a note; use names like E, F# or Bb`);
    const pitch = PITCH[m[1]!]! + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
    return STANDARD[i]! + ((((pitch - STANDARD[i]! + 6) % 12) + 12) % 12) - 6;
  });

  // ---------- Read each line into one token per 16th ----------
  interface Token { text: string; at: number }
  const lines: { name: string; at: number; tokens: Token[] }[] = [];
  let at = 0;
  for (const text of tab.split('\n')) {
    const from = at;
    at += text.length + 1;
    if (!text.trim()) continue;
    const bar = text.indexOf('|');
    const name = text.slice(0, Math.max(0, bar)).trim();
    const expected = [...NAMES, 'PM'][lines.length];
    if (!expected) fail(from, 'nothing may follow the PM line');
    if (bar < 0 || name !== expected) fail(from, `this line must start with "${expected}|"`);
    if (!text.trimEnd().endsWith('|')) fail(from + text.trimEnd().length, 'the line must end with "|"');
    const tokens: Token[] = [];
    const re = expected === 'PM' ? /[-x|]/y : /\(\d+\)|[-\d|]/y;
    let inBar = 0, bars = 0;
    for (re.lastIndex = bar + 1; re.lastIndex < text.trimEnd().length; ) {
      const i = re.lastIndex;
      const m = re.exec(text);
      if (!m) return fail(from + i, `unexpected "${text[i]}"; ${expected === 'PM' ? 'use "-" or "x"' : 'use "-", a fret 0 to 9, or a fret in parentheses like (12)'}`);
      if (m[0] === '|') {
        bars++;
        if (inBar !== 16) fail(from + i, `bar ${bars} of the ${expected} line has ${inBar} sixteenths instead of 16`);
        inBar = 0;
        continue;
      }
      if (Number(m[0].replace(/[()]/g, '')) > 24) fail(from + i, `fret ${m[0]} is past the 24th`);
      tokens.push({ text: m[0], at: from + i });
      inBar++;
    }
    if (lines[0] && tokens.length !== lines[0].tokens.length) fail(from, `the ${expected} line has ${tokens.length / 16} bars; the e line has ${lines[0].tokens.length / 16}`);
    lines.push({ name, at: from, tokens });
  }
  if (lines.length < 6) fail(tab.trimEnd().length, `expected the six strings ${NAMES.join(' ')}, found ${lines.length}`);
  const length = lines[0]!.tokens.length;

  // ---------- Notes ring until the next one starts ----------
  const mute = lines[6]?.tokens;
  const frets = lines.slice(0, 6);
  const played = Array.from({ length }, (_, i) => frets.some((s) => s.tokens[i]!.text !== '-'));
  if (!played.includes(true)) fail(0, 'the riff has no notes');
  return played.map((on, i) => {
    const muted = mute?.[i]!.text === 'x';
    if (muted && !on) fail(mute![i]!.at, 'palm mute "x" with no note on that 16th; check that the bars line up');
    if (!on) return [];
    let steps = 1;
    while (steps < 12 && !played[(i + steps) % length]) steps++;
    const ms = Math.round((steps * 15000) / bpm);
    return frets.flatMap((s, n) => {
      const fret = s.tokens[i]!.text;
      return fret === '-' ? [] : [`g${open[n]! + Number(fret.replace(/[()]/g, ''))}.${ms}.${muted ? 1 : 0}`];
    });
  });
}
