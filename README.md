# hardik-site

Personal site of Hardik Bhatia, Full-Stack & AI Developer in Mumbai.
A playable drum kit. Astro (static), TypeScript strict, plain CSS, Web Audio with no sound files.

```sh
npm install
npm run dev        # http://localhost:4321
npm run check      # type check
npm run build      # fetches GitHub data, then builds to dist/
npm run preview
npm test           # acceptance tests against dist/ (needs Chrome)
npm run links      # broken internal links in dist/
npm run lighthouse # budgets, then saves the scores the site shows; LH_DEVICE=desktop for desktop
```

## Where things live

| What | File |
| --- | --- |
| Home page copy, experience, hackathons, "also built", off-the-clock cards | `src/data/site.ts` |
| LinkedIn headline, role and featured posts | `src/data/linkedin.ts` |
| Achievements: the hero's board and numbers, and The Record | `src/data/achievements.ts` |
| Project pages | `src/data/projects.ts` |
| Screenshots | `src/assets/work/<slug>/` |
| Colours, type, layout | `src/styles/global.css` |
| GitHub data: heatmap, setlist, languages, pins, test counts (refreshed on every build) | `src/data/github.json`, `scripts/fetch-github.mjs` |
| Live ticker and its GitHub check in the browser | `src/components/Ticker.astro` |
| Rebuild every 6 hours | `.github/workflows/sync.yml` |
| Drum kit drawing (off the home page; drop `<Kit />` anywhere to bring it back) | `src/components/kit/` |
| Guitar riff (TAB you can edit) and the player's tempo | `src/data/riff.ts` |
| Player, sequencer, drum groove | `src/scripts/transport.ts` |
| Drum and guitar sounds | `src/scripts/drums.ts` |
| Lighthouse scores on the page | `src/data/lighthouse.json` |
| Open Graph images | `src/pages/og/[slug].png.ts` |
| Headers and caching | `vercel.json` |

## Optional extras

- **Portrait:** add `src/assets/me/portrait.jpg` (4:5 works best). It replaces the monogram.
- **Résumé:** add `public/resume.pdf`. A link appears in the Say hi section.
- **Riff:** edit the TAB in `src/data/riff.ts`. A mistake stops the build and names the line and column.
- **Off the clock:** add or edit cards in `offTheClock`, `src/data/site.ts`.
- **Card preview video:** add `src/assets/work/<slug>/preview.mp4`. It plays muted on hover.
- **Favicons:** edit `public/favicon.svg`, then run `node scripts/make-icons.mjs`.

## Updating LinkedIn

LinkedIn has no API for personal profiles, so the site never fetches or scrapes it.
Edit `src/data/linkedin.ts` (headline, role, company, location, up to 3 featured posts with your own one-line summaries).
Commit and push: Vercel rebuilds on every push to `main`. A bad link stops the build and says why.

Deploying: see [DEPLOY.md](DEPLOY.md).
