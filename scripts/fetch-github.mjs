// Fetches every real number the site shows, before each build. Each block is cached
// on its own in src/data/github.json: if GitHub can't be reached, the old block is kept
// and marked stale, so the page says "Data from <date>" instead of "Updated <date>".
// A block that was never fetched stays null and its part of the page is hidden.
// A full run is about 35 API calls; a token (GH_TOKEN, or GITHUB_TOKEN in Actions) lifts the
// limit from 60 to 5000 an hour. It is only ever sent to api.github.com, never to the page.
import { readFile, writeFile } from 'node:fs/promises';

const USER = 'HNTRHACK';
const OUT = new URL('../src/data/github.json', import.meta.url);
const UA = { 'User-Agent': 'hardik-site-build' };
const TOKEN = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
const AUTH = TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {};
const PIN_FALLBACK = ['OMEN', 'chaipay', 'careseal', 'DUMPWISE', 'hardik-world', 'hardik-site'].map((r) => `${USER}/${r}`);

// The six setlist rows and the repo each one plays.
const SETLIST = {
  omen: `${USER}/OMEN`,
  chaipay: `${USER}/chaipay`,
  'federated-clinical': 'SohaKhare/federated-clinical-platform',
  umang: `${USER}/Artemis26`,
  orion: 'parthpalav/TrafficAnalyser_-Datathon_BigD',
  'cobra-kai': `${USER}/cobra-kai-dashboard`,
};

// Test counts, shown only while the repo's own document still says so.
const FACTS = [
  { repo: 'OMEN', file: 'README.md', needs: ['68 Node tests', '18 Solidity tests'], value: '86', text: 'tests: 68 Node and 18 Solidity' },
  { repo: 'DUMPWISE', file: 'README.md', needs: ['23 unit tests + 21 database-backed end-to-end tests'], value: '44', text: 'tests: 23 unit and 21 end-to-end' },
  { repo: 'careseal', file: 'PHASE_STATUS.md', needs: ['22 passed'], value: '22', text: 'API tests passing' },
];

const request = async (url, headers = {}) => {
  const res = await fetch(url, { headers: { ...UA, ...headers }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`${res.status} from ${new URL(url).pathname}`);
  return res;
};
const api = (path) => request(`https://api.github.com/${path}`, AUTH);
const json = async (path) => (await api(path)).json();

async function calendar() {
  const html = await (await request(`https://github.com/users/${USER}/contributions`)).text();
  const counts = new Map();
  for (const m of html.matchAll(/<tool-tip[^>]*for="([^"]+)"[^>]*>([^<]*)<\/tool-tip>/g)) {
    const n = m[2].match(/^([\d,]+) contributions?/);
    counts.set(m[1], n ? Number(n[1].replace(/,/g, '')) : 0);
  }
  const days = [];
  for (const m of html.matchAll(/<td[^>]*ContributionCalendar-day[^>]*>/g)) {
    const date = m[0].match(/data-date="([\d-]+)"/)?.[1];
    const level = Number(m[0].match(/data-level="(\d)"/)?.[1] ?? 0);
    const id = m[0].match(/id="([^"]+)"/)?.[1];
    if (date) days.push({ date, count: counts.get(id) ?? 0, level });
  }
  days.sort((a, b) => a.date.localeCompare(b.date));
  if (days.length < 300) throw new Error(`only ${days.length} days parsed`);
  for (let i = 1; i < days.length; i++) {
    if (Date.parse(days[i].date) - Date.parse(days[i - 1].date) !== 864e5) throw new Error(`calendar gap at ${days[i].date}`);
  }
  const total = days.reduce((s, d) => s + d.count, 0);
  // Every level empty while the year has commits means the page's markup changed.
  if (total === 0) throw new Error('calendar parsed as empty');
  return { total, days };
}

const isoDay = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

// First to last commit, cut into 16 equal slices of time.
async function setlist() {
  const items = {};
  for (const [slug, repo] of Object.entries(SETLIST)) {
    const times = [];
    for (let page = 1; ; page++) {
      const batch = await json(`repos/${repo}/commits?per_page=100&page=${page}`);
      times.push(...batch.map((c) => c.commit.author.date));
      if (batch.length < 100) break;
    }
    times.sort((a, b) => Date.parse(a) - Date.parse(b));
    const first = Date.parse(times[0]);
    const span = Date.parse(times.at(-1)) - first || 1;
    const slices = Array(16).fill(0);
    for (const t of times) slices[Math.min(15, Math.floor(((Date.parse(t) - first) / span) * 16))]++;
    const days = (Date.parse(isoDay(times.at(-1))) - Date.parse(isoDay(times[0]))) / 864e5 + 1;
    items[slug] = { commits: times.length, days, slices };
  }
  return { items };
}

async function repos() {
  const all = (await json(`users/${USER}/repos?per_page=100`)).filter((r) => !r.fork);
  const bytes = {};
  for (const r of all) {
    for (const [lang, n] of Object.entries(await json(`repos/${r.full_name}/languages`))) bytes[lang] = (bytes[lang] ?? 0) + n;
  }
  const sorted = Object.entries(bytes).sort((a, b) => b[1] - a[1]);
  const total = sorted.reduce((s, [, n]) => s + n, 0);
  const languages = sorted.slice(0, 6).map(([name, n]) => ({ name, bytes: n }));
  const other = sorted.slice(6).reduce((s, [, n]) => s + n, 0);
  if (other) languages.push({ name: 'Other', bytes: other });
  return { publicRepos: all.length, total, languages };
}

async function pinned() {
  const html = await (await request(`https://github.com/${USER}`)).text();
  const pins = [...html.matchAll(/pinned-item-list-item-content[\s\S]*?href="\/([^"]+)"/g)].map((m) => m[1]);
  const items = [];
  for (const name of pins.length ? pins : PIN_FALLBACK) {
    const r = await json(`repos/${name}`);
    const res = await api(`repos/${name}/commits?per_page=1`);
    const [last] = await res.json();
    const pages = res.headers.get('link')?.match(/[?&]page=(\d+)>; rel="last"/)?.[1];
    const live = r.homepage && !r.homepage.includes('github.com') ? r.homepage : null;
    items.push({
      name: r.name, url: r.html_url, description: r.description, language: r.language,
      stars: r.stargazers_count, commits: Number(pages ?? 1), lastCommit: last.commit.author.date, live,
    });
  }
  return { fromPins: pins.length > 0, items };
}

async function activity() {
  const since = (d) => new Date(Date.now() - d * 864e5).toISOString().slice(0, 10);
  const count = async (d) => {
    const r = await json(`search/commits?per_page=1&q=author:${USER}+author-date:>=${since(d)}`);
    if (r.incomplete_results) throw new Error('commit search incomplete');
    return r.total_count;
  };
  return { commits30: await count(30), commits90: await count(90) };
}

async function facts() {
  const items = [];
  for (const { repo, file, needs, value, text } of FACTS) {
    const body = await (await request(`https://raw.githubusercontent.com/${USER}/${repo}/HEAD/${file}`)).text();
    if (needs.every((n) => body.includes(n))) items.push({ repo, value, text, source: file, url: `https://github.com/${USER}/${repo}/blob/HEAD/${file}` });
    else console.log(`github: ${repo}/${file} no longer backs "${value} ${text}"; hiding it`);
  }
  return { items };
}

// Newest public push, for the hero. Event payloads carry no commit message, so look it up.
async function latest() {
  const push = (await json(`users/${USER}/events/public?per_page=30`))
    .filter((e) => e.type === 'PushEvent' && e.payload?.head)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  if (!push) throw new Error('no recent public push');
  const message = (await json(`repos/${push.repo.name}/commits/${push.payload.head}`)).commit.message.split('\n')[0].trim();
  return { message, repo: push.repo.name.split('/')[1], url: `https://github.com/${push.repo.name}`, at: push.created_at };
}

// This site's own CI. Nothing is shown until a run on main has passed once.
async function ci() {
  const { workflow_runs: runs } = await json(`repos/${USER}/hardik-site/actions/workflows/ci.yml/runs?branch=main&status=completed&per_page=30`);
  if (!runs.some((r) => r.conclusion === 'success')) throw new Error('no passing run yet');
  return { conclusion: runs[0].conclusion, url: runs[0].html_url, ranAt: runs[0].created_at };
}

const cached = JSON.parse(await readFile(OUT, 'utf8').catch(() => '{}'));
const today = isoDay(new Date());
const out = { user: USER };
for (const [name, load] of Object.entries({ calendar, setlist, repos, pinned, activity, facts, latest, ci })) {
  try {
    out[name] = { at: today, stale: false, ...(await load()) };
    console.log(`github: ${name} updated`);
  } catch (err) {
    // A stale "currently building" line would be untrue, so that one is dropped, not cached.
    out[name] = name !== 'latest' && cached[name] ? { ...cached[name], stale: true } : null;
    console.log(`github: ${name} failed (${err.message}); ${out[name] ? `using data from ${out[name].at}` : 'hidden'}`);
  }
}
await writeFile(OUT, JSON.stringify(out, null, 1) + '\n');
