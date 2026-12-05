// The one place for LinkedIn details. LinkedIn has no API for personal profiles, so this file
// is updated by hand: edit it, push, and the site redeploys. Nothing here is fetched or scraped.
export const linkedin = {
  url: 'https://linkedin.com/in/hardik-bhatia',
  /** Keep this the same as the headline on your profile. */
  headline: 'Full-Stack & AI Developer',
  role: 'Joint Operations & PR Head',
  company: 'CSI KJSSE',
  location: 'Mumbai, India',
  /**
   * Up to 3 of your own posts, each with your one-line summary, e.g.
   * { url: 'https://www.linkedin.com/posts/…', title: 'What I learned shipping OMEN in 36 hours' }
   */
  featured: [] as { url: string; title: string }[],
};

// Checked at build time, so a typo stops the build instead of shipping a broken link.
if (linkedin.featured.length > 3) throw new Error('src/data/linkedin.ts: at most 3 featured posts');
for (const p of [linkedin, ...linkedin.featured]) {
  if (!/^https:\/\/(www\.)?linkedin\.com\//.test(p.url)) throw new Error(`src/data/linkedin.ts: not a LinkedIn link: ${p.url}`);
}
