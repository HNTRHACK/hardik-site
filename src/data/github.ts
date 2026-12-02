// Typed view of github.json (written by scripts/fetch-github.mjs). A null block has never
// been fetched, and the part of the page that needs it is left out.
import raw from './github.json';

interface Block { at: string; stale: boolean }
export interface Day { date: string; count: number; level: number }
export interface Slices { commits: number; days: number; slices: number[] }
interface GitHub {
  user: string;
  calendar: (Block & { total: number; days: Day[] }) | null;
  setlist: (Block & { items: Record<string, Slices> }) | null;
  repos: (Block & { publicRepos: number; total: number; languages: { name: string; bytes: number }[] }) | null;
  pinned: (Block & { fromPins: boolean; items: { name: string; url: string; description: string | null; language: string | null; stars: number; commits: number; lastCommit: string; live: string | null }[] }) | null;
  activity: (Block & { commits30: number; commits90: number }) | null;
  facts: (Block & { items: { repo: string; value: string; text: string; source: string; url: string }[] }) | null;
  latest: (Block & { message: string; repo: string; url: string }) | null;
  ci: (Block & { conclusion: string; url: string; ranAt: string }) | null;
}
export const github = raw as unknown as GitHub;

export const date = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const freshness = (b: Block) => (b.stale ? `Data from ${date(b.at)}` : `Updated ${date(b.at)}`);
