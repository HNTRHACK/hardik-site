import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { parseRiff } from '../src/data/parse-riff';
import { riff } from '../src/data/riff';
import { achievements, boardLine } from '../src/data/achievements';

const KEYS = { kick: 's', tom: 'd', snare: 'f', hat: 'j', crash: 'k', ride: 'l', guitar: 'g' } as const;
const DRUMS = ['kick', 'tom', 'snare', 'hat', 'crash', 'ride'] as const;
const riffNotes = parseRiff(riff, readFileSync('src/data/riff.ts', 'utf8')).flat().length;
const live = (page: Page) => page.locator('[data-say]');
const soundOff = (page: Page) => page.addInitScript(() => { if (!localStorage.getItem('sound')) localStorage.setItem('sound', 'off'); });

/** Counts real buffer starts, so "it plays" means sound was scheduled. Drum hits carry a little
 * random pitch; guitar notes play at exactly 1, which tells the two apart. */
async function spy(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { sounds: number; guitar: number };
    Object.assign(w, { sounds: 0, guitar: 0 });
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...a) { w.sounds++; if (this.playbackRate.value === 1) w.guitar++; return start.apply(this, a); };
  });
}
const sounds = (page: Page) => page.evaluate(() => (window as unknown as { sounds: number }).sounds);
const guitar = (page: Page) => page.evaluate(() => (window as unknown as { guitar: number }).guitar);
/** Laptops: scroll to where the setlist pins, with the first cards showing. */
const toCards = async (page: Page) => (await settle(page), page.evaluate(() => scrollTo({ top: document.querySelector('[data-rail]')!.getBoundingClientRect().top + scrollY - 60, behavior: 'instant' })));
// The page asks GitHub for a newer push. Tests answer for GitHub, so they never spend the real
// rate limit (60 an hour) and always see the build's data unless a test says otherwise.
test.beforeEach(async ({ page }) => { await page.route('https://api.github.com/**', (r) => r.fulfill({ json: [] })); });

/** The board ticks quietly once sound runs; tests that count every sound stop it with Pause motion. */
const quiet = (page: Page) => page.addInitScript(() => localStorage.setItem('still', '1'));
/** Laptops: wait for both pinned sections to have measured, so scroll positions are final. */
const settle = (page: Page) => page.waitForFunction(() => !matchMedia('(min-width: 1024px)').matches || matchMedia('(prefers-reduced-motion: reduce)').matches || document.querySelector('[data-rec]')!.classList.contains('is-pinned'));

/** The drum keys work anywhere on the page. */
const strike = (page: Page, piece: keyof typeof KEYS) => page.keyboard.press(KEYS[piece]);

test('0. nothing makes sound until asked; every drum key and the riff play', async ({ page }) => {
  await spy(page);
  await quiet(page);
  await page.goto('/');
  await page.waitForTimeout(800);
  expect(await sounds(page)).toBe(0);
  for (const p of DRUMS) await strike(page, p);
  await expect.poll(() => sounds(page), { timeout: 8000 }).toBe(DRUMS.length);
  // G plays the whole riff, once, without changing what the player has selected.
  await strike(page, 'guitar');
  await expect(page.locator('[data-now]')).toHaveText('Now playing: Guitar riff');
  await expect(live(page)).toHaveText('Stopped', { timeout: 12_000 });
  expect(await sounds(page)).toBe(DRUMS.length + riffNotes);
  await expect(page.locator('[data-transport-play]')).toContainText('Play groove');
});

test('1. the drum kit picture is off the home page, and the keys still play from anywhere', async ({ page }) => {
  await spy(page);
  await quiet(page);
  await page.goto('/');
  await expect(page.locator('.kit, [data-piece], .cue')).toHaveCount(0);
  await expect(page.locator('.kit__name')).toHaveCount(0);
  await expect(page.locator('.nav a.nav__name')).toHaveText('Hardik Bhatia');
  // Far down the page, nothing focused: still a snare.
  await page.evaluate(() => document.getElementById('stats')!.scrollIntoView({ behavior: 'instant' }));
  await strike(page, 'snare');
  await expect.poll(() => sounds(page)).toBe(1);
  // The switch turns them off (WCAG 2.1.4), and it is remembered.
  await page.locator('[data-keys]').evaluate((b) => (b as HTMLButtonElement).click());
  await strike(page, 'snare');
  await page.waitForTimeout(300);
  expect(await sounds(page)).toBe(1);
  await page.reload();
  await expect(page.locator('[data-keys]')).toHaveAttribute('aria-pressed', 'false');
});

test('2. sound off: keys stay silent until it is turned on', async ({ page }) => {
  await soundOff(page);
  await spy(page);
  await page.goto('/');
  await strike(page, 'snare');
  await page.waitForTimeout(300);
  expect(await sounds(page)).toBe(0);
  await page.locator('[data-sound]').click();
  await expect(page.locator('[data-sound]')).toHaveText('Sound on');
  await strike(page, 'snare');
  await expect.poll(() => sounds(page)).toBeGreaterThan(0);
  await page.reload();
  await expect(page.locator('[data-sound]')).toHaveAttribute('aria-pressed', 'true');
});

test('2b. keyboard only: a row from the player, every project', async ({ page }) => {
  await page.goto('/');
  const row = page.getByRole('button', { name: 'Select OMEN for the player' });
  await row.focus();
  await page.keyboard.press('Enter');
  await expect(row).toHaveAttribute('aria-pressed', 'true');
  const button = page.locator('[data-transport-play]');
  await expect(button).toContainText('Play OMEN');
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(button).toContainText('Stop');
  await expect(page.locator('[data-track="omen"]')).toHaveClass(/is-playing/);
  await page.keyboard.press('Enter');
  await expect(live(page)).toHaveText('Stopped');

  for (const slug of ['omen', 'chaipay', 'federated-clinical', 'umang', 'orion', 'cobra-kai']) {
    await page.goto('/');
    await page.locator(`[data-track="${slug}"] .track__title a`).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/work/${slug}/$`));
  }
});

test('3. typing in the form never plays a drum', async ({ page }) => {
  await spy(page);
  await page.goto('/');
  await page.locator('#hi-name').focus();
  await page.keyboard.type('sdf jkl g');
  await page.locator('#hi-topic').focus();
  await page.keyboard.press('f');
  await page.waitForTimeout(300);
  expect(await sounds(page)).toBe(0);
  await expect(page.locator('#hi-name')).toHaveValue('sdf jkl g');
});

test('4. one thing plays at a time, and it is announced', async ({ page }) => {
  await page.goto('/');
  await toCards(page);
  const chai = page.locator('[data-play="chaipay"]');
  const omen = page.locator('[data-play="omen"]');
  await chai.click();
  await expect(chai).toHaveAttribute('aria-pressed', 'true');
  await expect(chai).toHaveText('Stop');
  await omen.click();
  await expect(chai).toHaveAttribute('aria-pressed', 'false');
  await expect(chai).toHaveText('Play ChaiPay');
  await expect(omen).toHaveText('Stop');
  await expect(live(page)).toHaveText(/^Playing OMEN, \d+ commits over \d+ days?$/);
  await expect(page.locator('[data-now]')).toHaveText('Now playing: OMEN');
  await expect(page.locator('[data-track="omen"] .is-now')).toHaveCount(1);
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await expect(live(page)).toHaveText('Stopped');
  await expect(page.locator('.is-now')).toHaveCount(0);
});

test('5. each GitHub block says how fresh it is', async ({ page }) => {
  // EXPECT_STALE=1 when the site was built with GitHub unreachable.
  await page.goto('/');
  const want = process.env.EXPECT_STALE ? /Data from \d+ \w+ 20\d\d/ : /(Updated|Data from) \d+ \w+ 20\d\d/;
  for (const s of ['#work .fresh', '.heat__foot', '#engineering .fresh >> nth=0']) await expect(page.locator(s)).toHaveText(want);
  await expect(page.locator('.track')).toHaveCount(6);
});

test('6. an empty name is explained, focused, and nothing typed is lost', async ({ page }) => {
  await page.goto('/');
  await page.locator('#hi-org').fill('Acme');
  await page.locator('#hi-topic').selectOption('a project');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.locator('#hi-error')).toHaveText('Add your name');
  await expect(page.locator('#hi-name')).toBeFocused();
  await expect(page.locator('#hi-org')).toHaveValue('Acme');
  await expect(page.locator('#hi-topic')).toHaveValue('a project');
  // With a name it counts in, and offers the address when no mail app takes over.
  await page.locator('#hi-name').fill('Asha');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.locator('[data-countin] .is-on').first()).toBeVisible();
  await expect(page.locator('[data-hint]')).toContainText('Mail app didn’t open?', { timeout: 6000 });
});

test('7. 375px and 200% zoom: no sideways scroll, targets big enough', async ({ page, hasTouch }) => {
  // 200% zoom on a 1440px laptop is a 720px page; on a 375px phone it is 188px, below WCAG's 320px floor.
  for (const width of hasTouch ? [375, 320, 430] : [720, 512, 375]) {
    await page.setViewportSize({ width, height: 667 });
    await page.goto('/');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    for (const s of ['.steps', '[data-transport-play]', '[data-sound]', '#hi-name', '.pill--fill', '.rec__links a']) {
      const b = (await page.locator(s).first().boundingBox())!;
      expect(b.height, s).toBeGreaterThanOrEqual(44);
      expect(b.x + b.width, s).toBeLessThanOrEqual(width);
    }
  }
});

test('8. the player never covers the end of a page, and no page scrolls sideways', async ({ page }) => {
  for (const path of ['/', '/work/omen/', '/work/orion/', '/404.html']) {
    await page.goto(path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(page.viewportSize()!.width);
    await page.evaluate(() => scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }));
    await page.waitForTimeout(150);
    const gap = await page.evaluate(() => document.querySelector('.transport')!.getBoundingClientRect().top - document.querySelector('.footer')!.getBoundingClientRect().bottom);
    expect(gap, path).toBeGreaterThanOrEqual(0);
  }
  // Safe areas: simulate an iPhone home indicator.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride' as never, { insets: { bottom: 34 } } as never);
  await page.goto('/');
  await page.evaluate(() => scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }));
  const r = await page.evaluate(() => {
    const play = document.querySelector('[data-transport-play]')!.getBoundingClientRect();
    return { below: innerHeight - play.bottom, gap: document.querySelector('.transport')!.getBoundingClientRect().top - document.querySelector('.footer')!.getBoundingClientRect().bottom };
  });
  expect(r.below).toBeGreaterThanOrEqual(34);
  expect(r.gap).toBeGreaterThanOrEqual(0);
});

for (const path of ['/', '/work/omen/', '/404.html']) {
  test(`9. axe: no serious or critical issues on ${path}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(path);
    const { violations } = await new AxeBuilder({ page }).analyze();
    const bad = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(bad.map((v) => `${v.id}: ${v.nodes.slice(0, 4).map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  });
}

test('10. reduced motion: still, fully visible, and still playable', async ({ page }) => {
  await spy(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await strike(page, 'crash');
  await expect.poll(() => sounds(page), { timeout: 8000 }).toBe(1);
  await page.locator('[data-transport-play]').click();
  await expect(page.locator('[data-now]')).toHaveText('Now playing: Groove · Drums');
  await page.waitForTimeout(900);
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  expect(await page.evaluate(() => [...document.querySelectorAll('.reveal, .rec__card, .rec__total')].filter((e) => getComputedStyle(e).opacity !== '1').length)).toBe(0);
});

test('11. without JavaScript the record and the setlist are plain lists', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.locator('ol.rec__list > li')).toHaveCount(achievements.length);
  await expect(page.locator('.rec__card').first()).toBeVisible();
  await expect(page.locator('.flap__row')).toHaveCount(achievements.length);
  await expect(page.locator('.track__title a')).toHaveCount(6);
  await expect(page.locator('.transport')).toBeHidden();
  await expect(page.locator('.nav__links a').first()).toBeVisible();
  await context.close();
});

test('12. phone menu: Esc and Back close it, focus returns, links work', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'the menu is for small screens');
  await page.goto('/');
  const open = page.getByRole('button', { name: 'Menu' });
  const menu = page.locator('[data-menu]');
  await open.click();
  for (let i = 0; i < 14; i++) await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.activeElement === document.body || !!document.activeElement!.closest('dialog'))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(open).toBeFocused();
  await open.click();
  await page.goBack();
  await expect(menu).toBeHidden();
  await expect(page).toHaveURL('/');
  await open.click();
  await menu.getByRole('link', { name: 'Engineering' }).click();
  await expect(page).toHaveURL('/#engineering');
  await expect(page.locator('#engineering-title')).toBeInViewport();
});

test('14. the first hit waits for the sounds to load and is never dropped', async ({ page }) => {
  await spy(page);
  await quiet(page);
  await page.route('**/drums.*.js', async (r) => { await new Promise((ok) => setTimeout(ok, 700)); await r.continue(); });
  await page.goto('/');
  await strike(page, 'snare');
  await page.waitForTimeout(300);
  expect(await sounds(page)).toBe(0);
  await expect.poll(() => sounds(page)).toBe(1);
});

test('15. no audio: playback still moves and the player says why', async ({ page }) => {
  await spy(page);
  await page.addInitScript(() => { delete (window as { AudioContext?: unknown }).AudioContext; });
  await page.goto('/');
  await strike(page, 'snare');
  await expect(page.locator('[data-now]')).toHaveText('No sound in this browser');
  await toCards(page);
  await page.locator('[data-play="omen"]').click();
  await expect(page.locator('[data-track="omen"] .is-now')).toHaveCount(1);
  await expect(page.locator('[data-now]')).toHaveText('No sound in this browser');
});

test('16. playing a row with sound off says so in the player', async ({ page }) => {
  await soundOff(page);
  await page.goto('/');
  await toCards(page);
  await page.locator('[data-play="omen"]').click();
  await expect(page.locator('[data-now]')).toHaveText('Playing silently: OMEN');
  await expect(live(page)).toHaveText(/Sound is off$/);
});

test('13. the year plays once across the grid', async ({ page }) => {
  await page.goto('/');
  const play = page.locator('[data-play="year"]');
  await play.click();
  await expect(play).toHaveText('Stop');
  await expect(page.locator('.wk .is-now')).toHaveCount(1);
  await expect(live(page)).toHaveText('Stopped', { timeout: 18_000 });
  await expect(play).toHaveText('Play my year');
});

test('17. red, green, amber and pink each keep to their job', async ({ page }) => {
  for (const path of ['/', '/work/omen/', '/work/orion/', '/404.html']) {
    await page.goto(path);
    const stray = await page.evaluate(() => {
      const RED = 'rgb(255, 42, 31)', GREEN = 'rgb(57, 255, 20)', BLACK = 'rgb(10, 10, 11)', BONE = 'rgb(236, 232, 225)', PINK = 'rgb(245, 184, 212)', AMBER = 'rgb(255, 184, 0)';
      const bad: string[] = [];
      let amber = 0;
      for (const e of document.querySelectorAll('body *')) {
        const s = getComputedStyle(e);
        const name = `${e.tagName}.${e.getAttribute('class')}`;
        const text = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim());
        if (e.closest('.steps, .heat__grid, .legend, .rec__steps')) continue;
        // Text on red is black.
        if (s.backgroundColor === RED && text && s.color !== BLACK) bad.push(`text on red isn't black ${name}`);
        // Green means live: the ticker, the live counter and dot, the last-commit time, the player's LED.
        if (text && s.color === GREEN && !e.closest('.ticker, .num--live, .live, [data-live], .score')) bad.push(`green text ${name}`);
        if (s.color === GREEN && s.backgroundColor === BONE) bad.push(`green on bone ${name}`);
        if ((s.color === PINK || s.backgroundColor === PINK) && !e.closest('.mode')) bad.push(`pink outside the guitar ${name}`);
        if (text && s.color === AMBER) amber++;
      }
      if (amber > 6) bad.push(`amber used ${amber} times`);
      return bad;
    });
    expect(stray, path).toEqual([]);
  }
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName('Builds AI systems. Hacks in 36 hours.');
  await expect(page.locator('.about__track')).toContainText('Favourite drum track: Waiting for the End — Linkin Park');
  const track = page.getByRole('link', { name: /Waiting for the End/ });
  await expect(track).toHaveAttribute('target', '_blank');
  await expect(track).toHaveAttribute('rel', 'noopener');
  expect(await page.locator('iframe, audio').count()).toBe(0);
});

// ---------- The setlist ----------
const railInfo = (page: Page) => page.evaluate(() => {
  const rail = document.querySelector<HTMLElement>('[data-rail]')!;
  const cards = [...rail.querySelectorAll('.track')].map((c) => c.getBoundingClientRect());
  return {
    pinned: rail.classList.contains('is-pinned'),
    pinTop: rail.querySelector('.rail__pin')!.getBoundingClientRect().top,
    start: rail.getBoundingClientRect().top + scrollY - 60,
    distance: rail.offsetHeight - rail.querySelector<HTMLElement>('.rail__pin')!.offsetHeight,
    left: cards[0]!.left,
    visible: cards.filter((c) => c.right > 0 && c.left < innerWidth).length,
    full: cards.filter((c) => c.left >= -1 && c.right <= innerWidth + 1).length,
    lastRight: cards.at(-1)!.right,
    count: document.querySelector('[data-count-now]')!.textContent,
    pageWidth: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };
});
const jump = async (page: Page, y: number) => {
  await page.evaluate((top) => scrollTo({ top, behavior: 'instant' }), y);
  await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
};

test('18. work: pins on a laptop, swipes with snap on a phone, the page never scrolls sideways', async ({ page, isMobile, context }) => {
  await page.goto('/');
  await settle(page);
  let r = await railInfo(page);
  expect(r.pageWidth).toBe(0);
  if (isMobile) {
    expect(r.pinned).toBe(false);
    await toCards(page);
    const swipe = page.locator('[data-swipe]');
    await expect(swipe).toBeVisible();
    const box = (await page.locator('.track').first().boundingBox())!;
    expect(box.width / 390).toBeCloseTo(0.85, 1);
    expect(r.visible).toBe(2);
    const cdp = await context.newCDPSession(page);
    const finger = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x ? [{ x, y: 300 }] : [] });
    await finger('touchStart', 330);
    for (let x = 320; x >= 80; x -= 20) { await finger('touchMove', x); await page.waitForTimeout(16); }
    await finger('touchEnd');
    // Snapped: the second card rests on the page's left edge.
    await expect.poll(async () => Math.round((await page.locator('.track').nth(1).boundingBox())!.x)).toBe(16);
    await expect(page.locator('[data-count-now]')).toHaveText('02');
    await expect(swipe).toBeHidden();
    expect(await page.evaluate(() => scrollX)).toBe(0);
    return;
  }
  expect(r.pinned).toBe(true);
  await jump(page, r.start + 1);
  r = await railInfo(page);
  expect(r.full).toBe(2);
  expect(r.visible).toBe(3);
  expect(r.count).toBe('01');
  for (const f of [0.25, 0.5, 0.75, 1]) {
    await jump(page, r.start + r.distance * f);
    const now = await railInfo(page);
    expect(now.pinTop).toBeCloseTo(60, 0);
    // One pixel down is one pixel across, with the next card always on screen.
    expect(now.left).toBeCloseTo(40 - r.distance * f, 0);
    expect(now.visible).toBeGreaterThanOrEqual(2);
    expect(now.pageWidth).toBe(0);
  }
  expect((await railInfo(page)).lastRight).toBeCloseTo(1400, 0);
  await expect(page.locator('[data-count-now]')).toHaveText('06');
  // Released: the next scroll moves the page on.
  await jump(page, r.start + r.distance + 300);
  expect((await railInfo(page)).pinTop).toBeCloseTo(60 - 300, 0);
  // Flung from far below back to the top, it lands on the first card.
  await page.mouse.move(700, 400);
  for (let i = 0; i < 12; i++) await page.mouse.wheel(0, -1500);
  await expect.poll(async () => (await railInfo(page)).left).toBeCloseTo(40, 0);
});

test('19. work: resizing mid-scroll keeps the same card, in and out of the pin', async ({ page, isMobile }) => {
  test.skip(isMobile, 'pinning is for laptops');
  await page.goto('/');
  await settle(page);
  const r = await railInfo(page);
  await jump(page, r.start + r.distance * 0.4);
  await expect(page.locator('[data-count-now]')).toHaveText('03');
  for (const [width, height] of [[1200, 800], [800, 900], [1440, 900]] as const) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(400);
    const now = await railInfo(page);
    expect(now.pinned, String(width)).toBe(width >= 1024);
    expect(now.count, String(width)).toBe('03');
    expect(now.visible, String(width)).toBeGreaterThan(0);
    expect(now.pageWidth, String(width)).toBe(0);
    if (now.pinned) expect(now.pinTop).toBeCloseTo(60, 0);
  }
});

test('25. a link to a section below the pinned setlist lands on it', async ({ page }) => {
  await page.goto('/#stats');
  await page.waitForTimeout(600);
  await expect(page.locator('#stats-title')).toBeInViewport();
});

test('20. work: keyboard, skip link and reduced motion', async ({ page, isMobile }) => {
  await page.goto('/');
  await settle(page);
  await settle(page);
  const skip = page.getByRole('link', { name: 'Skip project list' });
  await skip.focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('.track__title a').first()).toBeFocused();
  for (let i = 1; i < 6; i++) {
    await page.keyboard.press('ArrowRight');
    const card = page.locator('.track').nth(i);
    await expect(card).toBeFocused();
    await expect.poll(async () => { const b = (await card.boundingBox())!; return b.x >= -1 && b.x + b.width <= page.viewportSize()!.width + 1; }).toBe(true);
  }
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('.track').nth(4)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('.track').nth(4).locator('a')).toBeFocused();
  await skip.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#also')).toBeInViewport();
  await expect(page.locator('ol.setlist > li')).toHaveCount(6);
  if (isMobile) return;
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  const r = await railInfo(page);
  expect(r.pinned).toBe(false);
  expect(r.distance).toBeLessThanOrEqual(0);
  expect(await page.locator('.setlist').evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
});

// ---------- Groove and riff ----------
test('21. the groove switch: three parts, remembered, changes mid-play', async ({ page, hasTouch }) => {
  await spy(page);
  await page.goto('/');
  const radio = (name: string) => page.getByRole('radio', { name });
  const pick = (name: string) => { const l = page.locator('.mode label', { hasText: name }); return hasTouch ? l.tap() : l.click(); };
  await expect(radio('Drums')).toBeChecked();
  await page.locator('[data-transport-play]').click();
  await expect(page.locator('[data-now]')).toHaveText('Now playing: Groove · Drums');
  await expect.poll(() => sounds(page)).toBeGreaterThan(4);
  expect(await guitar(page)).toBe(0);
  await pick('Both');
  await expect(page.locator('[data-now]')).toHaveText('Now playing: Groove · Both');
  await expect(live(page)).toHaveText('Playing groove, drums and guitar');
  await expect.poll(() => guitar(page)).toBeGreaterThan(0);
  await page.locator('[data-transport-play]').click();
  await expect(live(page)).toHaveText('Stopped');
  await page.reload();
  await expect(radio('Both')).toBeChecked();
  await radio('Both').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(radio('Guitar')).toBeChecked();
  await page.locator('[data-transport-play]').click();
  await expect(page.locator('[data-now]')).toHaveText('Now playing: Groove · Guitar');
});

test('22. "Both" stays in sync for 30 seconds', async ({ page }) => {
  test.setTimeout(60_000);
  await page.addInitScript(() => {
    const w = window as unknown as { starts: { when: number; now: number; guitar: boolean }[] };
    w.starts = [];
    const start = AudioBufferSourceNode.prototype.start;
    // Drum hits carry a little random pitch; guitar notes play at exactly 1.
    AudioBufferSourceNode.prototype.start = function (when = 0, ...a) { w.starts.push({ when, now: this.context.currentTime, guitar: this.playbackRate.value === 1 }); return start.call(this, when, ...a); };
    localStorage.setItem('groove', 'both');
    localStorage.setItem('still', '1');
  });
  await page.goto('/');
  await page.locator('[data-transport-play]').click();
  await expect(page.locator('[data-now]')).toHaveText('Now playing: Groove · Both');
  await page.waitForTimeout(30_500);
  const starts = await page.evaluate(() => (window as unknown as { starts: { when: number; now: number; guitar: boolean }[] }).starts);
  const step = 15 / riff.bpm, t0 = starts[0]!.when;
  const off = (g: boolean) => Math.max(...starts.filter((s) => s.guitar === g).map((s) => { const n = (s.when - t0) / step; return Math.abs(n - Math.round(n)) * step * 1000; }));
  expect(starts.at(-1)!.when - t0).toBeGreaterThan(30);
  expect(starts.filter((s) => s.guitar).length).toBeGreaterThan(riffNotes * 5);
  // Both parts sit on one grid to within a tenth of a millisecond, and nothing was scheduled late.
  expect(off(true)).toBeLessThan(0.1);
  expect(off(false)).toBeLessThan(0.1);
  expect(starts.filter((s) => s.when <= s.now).length).toBe(0);
});

test('23. a mistake in riff.ts is reported with its line and column', () => {
  const file = readFileSync('src/data/riff.ts', 'utf8').replace(/\r\n/g, '\n');
  const broken = (from: string, to: string, extra = {}) => () => parseRiff({ ...riff, ...extra, tab: riff.tab.replace(from, to) }, file.replace(from, to));
  expect(parseRiff(riff, file)).toHaveLength(32);
  expect(broken('5-7----|', '5-z----|')).toThrow(/riff\.ts, line 12, column 15: unexpected "z"/);
  expect(broken('5-7----|', '5-7---|')).toThrow(/line 12, column 19: bar 1 of the D line has 15 sixteenths instead of 16/);
  expect(broken('PM|-x', 'PM|x-')).toThrow(/line 15, column 4: palm mute "x" with no note/);
  expect(broken('A |', 'X |')).toThrow(/line 13, column 1: this line must start with "A\|"/);
  expect(broken('', '', { tuning: 'E A D G B' })).toThrow(/tuning needs 6 strings/);
  // A two-digit fret is one 16th, and down-tuning moves the open string.
  expect(broken('5-7----|', '5-(12)----|')()[11]).toEqual([expect.stringMatching(/^g62\./)]);
  expect(broken('', '', { tuning: 'D A D G B E' })()[1]).toEqual([expect.stringMatching(/^g38\./)]);
});

test('24. no old colours or fonts anywhere', () => {
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(`${dir}/${e.name}`) : `${dir}/${e.name}`));
  const old = /#(0b3954|0f4466|1e5578|bfd7ea|8fb0c8|ff6663|05202f|12486a|2e6a8e|ffa3a1|0b0a0c|16141a|2a2730|f1ece2|a39c92|121014|5e574f|d9a441|8a5d12|33c2b0|f0565b)\b|\b(Geist|Anton)\b/i;
  const bad = [...files('src'), ...files('public'), ...files('scripts'), ...files('dist')]
    .filter((f) => /\.(css|astro|ts|js|mjs|html|svg|webmanifest)$/.test(f))
    .filter((f) => old.test(readFileSync(f, 'utf8')));
  expect(bad).toEqual([]);
  // The spray-paint face is used once, as outlines drawn at build time; no page loads it.
  expect(files('dist').filter((f) => /rubik|spray/i.test(f))).toEqual([]);
});

test('25b. every colour pair used for text passes WCAG AA', () => {
  const css = readFileSync('src/styles/global.css', 'utf8');
  const hex = (name: string) => css.match(new RegExp(`--${name}: (#[0-9a-f]{6})`))![1]!;
  const lum = (h: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => { const c = parseInt(h.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const ratio = (a: string, b: string) => { const [x, y] = [lum(hex(a)), lum(hex(b))].sort((m, n) => n - m); return (x! + 0.05) / (y! + 0.05); };
  // [text, background], as the stylesheet uses them.
  const pairs = [
    ['bone', 'black'], ['bone', 'char'], ['bone', 'ink'], ['bone', 'raised'],
    ['grey', 'black'], ['grey', 'char'], ['grey', 'ink'], ['grey', 'raised'],
    ['red', 'black'], ['red', 'char'], ['black', 'red'],
    ['green', 'black'], ['green', 'char'], ['black', 'green'],
    ['amber', 'black'], ['amber', 'char'], ['black', 'bone'], ['black', 'pink'],
  ];
  const low = pairs.map(([a, b]) => [`${a} on ${b}`, +ratio(a!, b!).toFixed(2)] as const).filter(([, v]) => v < 4.5);
  expect(low).toEqual([]);
});

// ---------- Live GitHub data ----------
test('26. GitHub unreachable: the build data stays and nothing breaks', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('https://api.github.com/**', (r) => r.abort());
  await page.goto('/');
  await page.waitForTimeout(800);
  await expect(page.locator('[data-ticker] [data-live="repo"]').first()).toHaveText(/^HNTRHACK\//);
  await expect(page.locator('[data-updated]')).toHaveText(/^(Updated|Data from) \d+ \w+ 20\d\d$/);
  expect(errors).toEqual([]);
  // A rate limit is the same as no answer.
  await page.route('https://api.github.com/**', (r) => r.fulfill({ status: 403, json: { message: 'rate limit' } }));
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await page.waitForTimeout(800);
  await expect(page.locator('[data-updated]')).toHaveText(/^(Updated|Data from) \d+ \w+ 20\d\d$/);
  expect(errors).toEqual([]);
});

test('27. a newer push shows up in the ticker and the hero', async ({ page }) => {
  const at = new Date(Date.now() - 2 * 3600_000).toISOString();
  await page.route('https://api.github.com/**', (r) => r.fulfill({ json: [{ type: 'PushEvent', created_at: at, repo: { name: 'HNTRHACK/brand-new' }, payload: { commits: [{ message: 'Ship the thing\n\nlong body' }] } }] }));
  await page.goto('/');
  await expect(page.locator('[data-ticker] [data-live="repo"]').first()).toHaveText('HNTRHACK/brand-new');
  await expect(page.locator('[data-ticker] [data-live="ago"]').first()).toHaveText('2 hours ago');
  await expect(page.locator('[data-live="link"]')).toHaveAttribute('href', 'https://github.com/HNTRHACK/brand-new');
  await expect(page.locator('[data-live="message"]')).toHaveText('Ship the thing · ');
  await expect(page.locator('[data-updated]')).toHaveText(/^Updated \d\d:\d\d$/);
  // Cached for the session: a reload asks GitHub nothing new.
  let asked = 0;
  await page.route('https://api.github.com/**', (r) => { asked++; return r.fulfill({ json: [] }); });
  await page.reload();
  await expect(page.locator('[data-ticker] [data-live="repo"]').first()).toHaveText('HNTRHACK/brand-new');
  expect(asked).toBe(0);
});

// ---------- Motion ----------
test('28. reduced motion turns off every effect, and nothing hides content', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.waitForTimeout(500);
  const state = await page.evaluate(() => ({
    animations: document.getAnimations().length,
    loader: !!document.querySelector('[data-loader]:not([hidden])'),
    lettersGo: document.querySelector('[data-hero]')!.classList.contains('go'),
    hidden: [...document.querySelectorAll('.ch')].filter((c) => getComputedStyle(c).transform !== 'none').length,
    marquee: getComputedStyle(document.querySelector('.marquee__track')!).flexWrap,
    dup: getComputedStyle(document.querySelector('.marquee__dup')!).display,
    rows: [...document.querySelectorAll('.flap__row')].filter((r) => getComputedStyle(r).display !== 'none').length,
    pinned: document.querySelector('[data-rec]')!.classList.contains('is-pinned'),
  }));
  expect(state).toEqual({ animations: 0, loader: false, lettersGo: false, hidden: 0, marquee: 'wrap', dup: 'none', rows: achievements.length, pinned: false });
});

test('29. "Pause motion" stops everything that loops, and is remembered', async ({ page }) => {
  await page.goto('/');
  const looping = () => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && (a.effect as KeyframeEffect).getComputedTiming().iterations === Infinity).length);
  await expect.poll(looping).toBeGreaterThan(0);
  const pause = page.getByRole('button', { name: 'Pause motion' });
  await pause.click();
  await expect(page.getByRole('button', { name: 'Play motion' })).toHaveAttribute('aria-pressed', 'true');
  expect(await looping()).toBe(0);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Play motion' })).toBeVisible();
  expect(await looping()).toBe(0);
});

test('30. the loader shows once a session and never blocks', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-loader]')).toBeAttached();
  await page.getByRole('link', { name: 'See the record' }).click();
  await page.goto('/work/omen/');
  await expect(page.locator('[data-loader]')).not.toBeAttached();
});

// ---------- The landing and the record ----------
test('31. the board shows real results, and Pause motion stops it', async ({ page }) => {
  await page.goto('/');
  const real = achievements.map(boardLine).map(([a, b]) => `${a} ${b}`);
  const shown = () => page.locator('.flap__row').evaluateAll((rows) => rows.slice(0, 3).map((r) => [...r.querySelectorAll('.flap__line')].map((l) => l.textContent!.trim().replace(/\s+/g, ' ')).join(' ')));
  for (const row of await shown()) expect(real).toContain(row);
  // Between flips (every 3 s, done in about 1.1 s) every row is again a real result.
  await page.waitForTimeout(5000);
  const later = await shown();
  for (const row of later) expect(real).toContain(row);
  await page.getByRole('button', { name: 'Pause motion' }).click();
  await page.waitForTimeout(3500);
  expect(await shown()).toEqual(later);
  // The numbers are real too.
  await expect(page.locator('.score__v .sr-only')).toHaveText([String(achievements.filter((a) => a.hackathon).length), /^\d+$/, /^\d+$/, /^\d+$/]);
});

const toRecord = (page: Page, f: number) => page.evaluate((f) => {
  const r = document.querySelector<HTMLElement>('[data-rec]')!;
  const start = r.getBoundingClientRect().top + scrollY - 60;
  scrollTo({ top: start + (r.offsetHeight - r.querySelector<HTMLElement>('.rec__pin')!.offsetHeight) * f, behavior: 'instant' });
}, f);

test('32. the record pins on a laptop and stacks on a phone', async ({ page, isMobile }) => {
  await page.goto('/');
  await settle(page);
  const landed = () => page.locator('.rec__card.is-in').count();
  if (isMobile) {
    expect(await page.locator('[data-rec]').getAttribute('class')).not.toContain('is-pinned');
    for (const card of await page.locator('.rec__card').all()) { await card.scrollIntoViewIfNeeded(); await page.waitForTimeout(80); }
    await expect.poll(landed).toBe(achievements.length);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    return;
  }
  await expect(page.locator('[data-rec]')).toHaveClass(/is-pinned/);
  await toRecord(page, 0.02);
  await page.waitForTimeout(150);
  const pinTop = () => page.locator('.rec__pin').evaluate((e) => Math.round(e.getBoundingClientRect().top));
  expect(await pinTop()).toBe(60);
  expect(await landed()).toBe(0);
  await toRecord(page, 0.5);
  await expect.poll(landed).toBeGreaterThan(2);
  expect(await landed()).toBeLessThan(achievements.length);
  expect(await pinTop()).toBe(60);
  await toRecord(page, 1);
  await expect.poll(landed).toBe(achievements.length);
  await expect(page.locator('.rec__total')).toHaveClass(/is-in/);
  // Scrolling back lifts the later cards off the pile again.
  await toRecord(page, 0.2);
  await expect.poll(landed).toBeLessThan(3);
  // Released after the end.
  await toRecord(page, 1);
  await page.mouse.wheel(0, 600);
  await expect.poll(pinTop).toBeLessThan(60);
  // A focused card that hasn't landed yet brings the playhead to it.
  await toRecord(page, 0);
  const linked = page.locator('.rec__card:has(a)').last();
  await linked.locator('a').first().focus();
  await expect(linked).toHaveClass(/is-in/);
});

test('33. the record makes no sound until sound is running, then at most one hit per 120 ms', async ({ page, isMobile }) => {
  await spy(page);
  await quiet(page);
  await page.goto('/');
  const through = async () => {
    if (isMobile) for (const card of await page.locator('.rec__card').all()) await card.scrollIntoViewIfNeeded();
    else for (const f of [0.3, 0.6, 1]) { await toRecord(page, f); await page.waitForTimeout(50); }
  };
  // Sound is on by default, but nothing has been pressed: scrolling must stay silent.
  await through();
  await page.waitForTimeout(400);
  expect(await sounds(page)).toBe(0);
  // Press a key once (a real gesture), then scroll back and through again, fast.
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await strike(page, 'hat');
  await expect.poll(() => sounds(page)).toBe(1);
  await page.reload();
  await strike(page, 'hat');
  await expect.poll(() => sounds(page)).toBe(1);
  const t0 = Date.now();
  if (isMobile) {
    await page.locator('.rec__total').scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
  } else {
    // One jump lands every card in the same frame: only one may sound.
    await toRecord(page, 1);
    await page.waitForTimeout(300);
  }
  const hitsPlayed = (await sounds(page)) - 1;
  expect(hitsPlayed).toBeGreaterThan(0);
  expect(hitsPlayed).toBeLessThanOrEqual(Math.ceil((Date.now() - t0) / 120) + 1);
  if (!isMobile) expect(hitsPlayed).toBe(1);
});
