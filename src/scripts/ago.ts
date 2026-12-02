// "3 hours ago" style text. Used at build time and again in the browser so the
// hero's "Currently building" line stays accurate after the build.
const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 31536e6], ['month', 2592e6], ['week', 6048e5], ['day', 864e5], ['hour', 36e5], ['minute', 6e4],
];
const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

export function ago(iso: string, now = Date.now()): string {
  const diff = Date.parse(iso) - now;
  for (const [unit, ms] of UNITS) if (Math.abs(diff) >= ms) return rtf.format(Math.round(diff / ms), unit);
  return 'just now';
}
