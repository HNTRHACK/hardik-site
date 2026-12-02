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
| Project pages | `src/data/projects.ts` |
| Screenshots | `src/assets/work/<slug>/` |
| Colours, type, layout | `src/styles/global.css` |
| GitHub data: heatmap, setlist, languages, pins, test counts (refreshed on every build) | `src/data/github.json`, `scripts/fetch-github.mjs` |
| Drum kit drawing | `src/components/Kit.astro` |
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

Deploying: see [DEPLOY.md](DEPLOY.md).
