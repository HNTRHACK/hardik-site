// Guitar TAB, high string first: e B G D A E. One character per 16th note, 16 per bar, "|" between bars.
// "-" is a rest, 0 to 9 is a fret, and a two-digit fret goes in parentheses and counts as ONE 16th: (12).
// The last line, PM, is optional: "x" palm-mutes the note(s) on that 16th. Keep the first "|"s lined up ("e |", "PM|").
// bpm (40 to 240) sets the whole player's tempo; tuning runs low to high. A mistake stops the build with its line and column.
export const riff = {
  bpm: 100,
  tuning: 'E A D G B E',
  tab: `
e |----------------|----------------|
B |----------------|------------3---|
G |----------------|--------4-------|
D |---------5-7----|-----5----------|
A |-----5-7--------|--7-------------|
E |-0-0---------0--|0-------------0-|
PM|-x-x---------x--|x-------------x-|
`,
};
