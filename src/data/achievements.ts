// The record: every result, role and milestone, in date order. The single source for the hero's
// board, its numbers and The Record. Only facts already on this site, in MY PORTFOLIO or in
// hardik-world. Nothing here is a win yet: add one with kind 'win' and the kick, the totals
// and the board pick it up. Leave a field out rather than guess it.
export type Kind = 'win' | 'podium' | 'finalist' | 'role' | 'cert' | 'talk' | 'milestone';

export interface Achievement {
  /** "Winner", "Selected", "Frontend lead". */
  result: string;
  kind: Kind;
  event: string;
  /** YYYY-MM, or just YYYY while the month isn't known. */
  date: string;
  oneLiner: string;
  team?: 'Team' | 'Solo';
  proofUrl?: string;
  /** Links the card to /work/<slug>/. */
  projectSlug?: string;
  /** Counts as a hackathon in the totals. */
  hackathon?: boolean;
}

export const achievements: Achievement[] = [
  {
    result: 'Pitched',
    kind: 'milestone',
    event: 'Smart India Hackathon',
    date: '2024',
    oneLiner: 'Built and pitched a solution to a real-world problem statement at India’s national hackathon.',
    team: 'Team',
    hackathon: true,
  },
  {
    result: 'First-Year Representative',
    kind: 'role',
    event: 'CSI KJSSE',
    date: '2024-10',
    oneLiner: 'Helped deliver IDEA Hackathon, Bid by Bit 3.0 and an Algo Trading Workshop: logistics and communication.',
  },
  {
    result: 'Frontend Developer',
    kind: 'role',
    event: 'SWDC Virtual Lab, KJSSE',
    date: '2025-05',
    oneLiner: 'Responsive React interfaces for a platform where students run engineering experiments online.',
  },
  {
    result: 'Shipped in 24 hours',
    kind: 'milestone',
    event: 'Mumbai Hacks',
    date: '2025-11',
    oneLiner: 'Mind Mates, a full-stack AI platform: backend services, REST APIs with JWT auth, and sentiment analysis.',
    proofUrl: 'https://github.com/HNTRHACK/MINDMATE-MUMBAIHACKS',
    hackathon: true,
  },
  {
    result: 'Joint Operations & PR Head',
    kind: 'role',
    event: 'CSI KJSSE',
    date: '2026',
    oneLiner: 'Lead operations across 5 functions with a team of 43+. Plan and run technical events for 400+ attendees each.',
  },
  {
    result: 'Frontend lead',
    kind: 'milestone',
    event: 'BigD Datathon',
    date: '2026',
    oneLiner: 'ORION: AI traffic forecasting for Mumbai. I built the Three.js landing, the Mapbox map and the prediction client.',
    team: 'Team',
    proofUrl: 'https://github.com/parthpalav/TrafficAnalyser_-Datathon_BigD',
    projectSlug: 'orion',
    hackathon: true,
  },
  {
    result: 'Selected',
    kind: 'milestone',
    event: 'ETHGlobal Mumbai',
    date: '2026',
    oneLiner: 'One of 500+ builders at the 36-hour Ethereum hackathon. Built OMEN, ChaiPay and CareSeal.',
    proofUrl: 'https://github.com/HNTRHACK/OMEN',
    projectSlug: 'omen',
    hackathon: true,
  },
  {
    result: 'Certified',
    kind: 'cert',
    event: 'Financial Markets, Yale University (Coursera)',
    date: '2026',
    oneLiner: 'Risk, behavioural finance and securities.',
  },
];

export const year = (a: Achievement) => a.date.slice(0, 4);

/** One row of the hero's departure board, on two lines: "SELECTED" / "ETHGLOBAL MUMBAI · 2026". */
export const boardLine = (a: Achievement): [string, string] => [a.result.toUpperCase(), `${a.event.split(',')[0]} · ${year(a)}`.toUpperCase()];

/** Which drum a card hits when the playhead reaches it. */
export const drumFor = (k: Kind) => (k === 'win' ? 'kick' : k === 'podium' || k === 'finalist' ? 'snare' : 'hat');

const count = (f: (a: Achievement) => boolean) => achievements.filter(f).length;
export const totals = {
  wins: count((a) => a.kind === 'win'),
  finals: count((a) => a.kind === 'podium' || a.kind === 'finalist'),
  hackathons: count((a) => !!a.hackathon),
  roles: count((a) => a.kind === 'role'),
};

// Checked at build time, so a typo stops the build instead of shipping.
for (const a of achievements) {
  if (!/^\d{4}(-(0[1-9]|1[0-2]))?$/.test(a.date)) throw new Error(`src/data/achievements.ts: "${a.event}" has date "${a.date}"; use YYYY-MM or YYYY`);
  if (a.proofUrl && !/^https:\/\//.test(a.proofUrl)) throw new Error(`src/data/achievements.ts: "${a.event}" proof must be an https link`);
}
for (let i = 1; i < achievements.length; i++) {
  if (achievements[i]!.date < achievements[i - 1]!.date.slice(0, achievements[i]!.date.length)) throw new Error(`src/data/achievements.ts: "${achievements[i]!.event}" is out of date order`);
}
