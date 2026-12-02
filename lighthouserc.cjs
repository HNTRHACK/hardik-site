// Lighthouse CI: every category at 95 or higher, no layout shift, under 60 KB of script.
// Mobile by default; LH_DEVICE=desktop for the desktop run.
const min = (minScore) => ['error', { minScore, aggregationMethod: 'median-run' }];

module.exports = {
  ci: {
    collect: {
      staticDistDir: './dist',
      url: ['http://localhost/', 'http://localhost/work/omen/'],
      numberOfRuns: 3,
      settings: { ...(process.env.LH_DEVICE === 'desktop' && { preset: 'desktop' }), chromeFlags: '--headless=new --no-sandbox' },
    },
    assert: {
      assertions: {
        'categories:performance': min(0.95),
        'categories:accessibility': min(0.95),
        'categories:best-practices': min(0.95),
        'categories:seo': min(0.95),
        'cumulative-layout-shift': ['error', { maxNumericValue: 0.01 }],
        'resource-summary:script:size': ['error', { maxNumericValue: 60 * 1024 }],
      },
    },
  },
};
