// Copies the median scores of the last Lighthouse CI run into src/data/lighthouse.json,
// which the "How this site runs" table shows. Run through `npm run lighthouse`.
import { readdir, readFile, writeFile } from 'node:fs/promises';

const OUT = new URL('../src/data/lighthouse.json', import.meta.url);
const saved = JSON.parse(await readFile(OUT, 'utf8'));
const reports = [];
for (const f of await readdir('.lighthouseci')) {
  if (/^lhr-.+\.json$/.test(f)) reports.push(JSON.parse(await readFile(`.lighthouseci/${f}`, 'utf8')));
}

const groups = Object.groupBy(reports, (r) => `${new URL(r.finalDisplayedUrl).pathname} ${r.configSettings.formFactor}`);
for (const [key, runs] of Object.entries(groups)) {
  const [page, device] = key.split(' ');
  const median = runs.sort((a, b) => a.categories.performance.score - b.categories.performance.score)[Math.floor(runs.length / 2)];
  const score = (id) => Math.round(median.categories[id].score * 100);
  saved.runs = saved.runs.filter((r) => r.page !== page || r.device !== device);
  saved.runs.push({ page, device, performance: score('performance'), accessibility: score('accessibility'), bestPractices: score('best-practices'), seo: score('seo') });
}
saved.runs.sort((a, b) => a.page.localeCompare(b.page) || b.device.localeCompare(a.device));
saved.at = new Date().toISOString().slice(0, 10);
saved.source = process.env.CI ? 'CI run' : 'Local run';
await writeFile(OUT, JSON.stringify(saved, null, 1) + '\n');
console.table(saved.runs);
