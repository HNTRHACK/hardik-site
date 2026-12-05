import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { parseRiff } from '../src/data/parse-riff';
import { riff } from '../src/data/riff';

const DRUMS = ['kick', 'snare', 'hat', 'crash', 'tom', 'ride'];
const PIECES = [...DRUMS, 'guitar'];
const riffNotes = parseRiff(riff, readFileSync('src/data/riff.ts', 'utf8')).flat().length;
const pad = (page: Page, piece: string) => page.locator(`[data-piece="${piece}"] .pad`);
const live = (page: Page) => page.locator('[data-say]');
const soundOff = (page: Page) => page.addInitScript(() => { if (!localStorage.getItem('sound')) localStorage.setItem('sound', 'off'); });

/** Counts visible reactions and real buffer starts, so "it plays" means sound was scheduled. */
async function spy(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { hits: string[]; sounds: number; buzz: number };
    Object.assign(w, { hits: [], sounds: 0, buzz: 0 });
    new MutationObserver((ms) => {
      for (const m of ms) {
        const el = m.target as HTMLElement;
        if (el.classList?.contains('is-hit') && !m.oldValue?.includes('is-hit')) w.hits.push(el.dataset.piece!);
      }
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['class'], attributeOldValue: true });
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...a) { w.sounds++; return start.apply(this, a); };
    navigator.vibrate = () => { w.buzz++; return true; };
  });
}
const hits = (page: Page) => page.evaluate(() => (window as unknown as { hits: string[] }).hits);
const sounds = (page: Page) => page.evaluate(() => (window as unknown as { sounds: number }).sounds);
const buzz = (page: Page) => page.evaluate(() => (window as unknown as { buzz: number }).buzz);
/** Laptops: scroll to where the setlist pins, with the first cards showing. */
const toCards = (page: Page) => page.evaluate(() => scrollTo({ top: document.querySelector('[data-rail]')!.getBoundingClientRect().top + scrollY - 60, behavior: 'instant' }));
// The page asks GitHub for a newer push. Tests answer for GitHub, so they never spend the real
// rate limit (60 an hour) and always see the build's data unless a test says otherwise.
test.beforeEach(async ({ page }) => { await page.route('https://api.github.com/**', (r) => r.fulfill({ json: [] })); });

const strike = (page: Page, piece: string, touch: boolean) => (touch ? pad(page, piece).tap() : pad(page, piece).click());

test('0. nothing makes sound until asked, and every piece plays', async ({ page, hasTouch }) => {
  await spy(page);
  await page.goto('/');
  await page.waitForTimeout(800);
  expect(await sounds(page)).toBe(0);
  for (const p of DRUMS) await strike(page, p, !!hasTouch);
  await expect.poll(() => sounds(page), { timeout: 8000 }).toBe(DRUMS.length);
  expect(new Set(await hits(page))).toEqual(new Set(DRUMS));
  // The guitar plays the whole riff, once, without changing what the player has selected.
  await strike(page, 'guitar', !!hasTouch);
  await expect(page.locator('[data-now]')).toHaveText('Now playing: Guitar riff');
  await expect(live(page)).toHaveText('Stopped', { timeout: 12_000 });
  expect(await sounds(page)).toBe(DRUMS.length + riffNotes);
  expect(new Set(await hits(page))).toEqual(new Set(PIECES));
  await expect(page.locator('[data-transport-play]')).toContainText('Play groove');
  if (hasTouch) expect(await buzz(page)).toBeGreaterThan(0);
  await expect(page.locator('[data-tune]')).toBeHidden();
});

test('1. sound off: the snare still moves and "Turn on" appears by the kit', async ({ page, hasTouch }) => {
  await soundOff(page);
  await spy(page);
  await page.goto('/');
  await strike(page, 'snare', !!hasTouch);
  expect(await hits(page)).toContain('snare');
  await expect(page.locator('[data-note]')).toHaveText('Sound is off · Turn on');
  await expect(page.locator('[data-note]')).toBeInViewport();
  expect(await sounds(page)).toBe(0);
  await page.locator('[data-note] button').click();
  await expect(page.locator('[data-sound]')).toHaveText('Sound on');
  await expect(page.locator('[data-note]')).toBeEmpty();
  await strike(page, 'snare', !!hasTouch);
  await expect.poll(() => sounds(page)).toBeGreaterThan(0);
  await page.reload();
  await expect(page.locator('[data-sound]')).toHaveAttribute('aria-pressed', 'true');
});

test('2. keyboard only: kit, every piece, a row from the player, every project', async ({ page }) => {
  await spy(page);
  await page.goto('/');
  const kit = page.getByRole('group', { name: 'Drum kit' });
  for (let i = 0; i < 25 && !(await kit.evaluate((k) => k === document.activeElement)); i++) await page.keyboard.press('Tab');
  await expect(kit).toBeFocused();
  const y = await page.evaluate(() => scrollY);
  for (const k of [' ', 'f', 'j', 'k', 'd', 'l', 'g']) await page.keyboard.press(k);
  await expect.poll(async () => new Set(await hits(page))).toEqual(new Set(PIECES));
  await page.keyboard.press('g');
  await expect(live(page)).toHaveText('Stopped');
  expect(await page.evaluate(() => scrollY)).toBe(y);
  await page.keyboard.press('Tab');
  await expect(page.locator('.pc:focus')).toHaveAttribute('aria-label', /, press /);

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
  // A tall window keeps the kit on screen while the form has focus.
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 20000 });
  await page.locator('#hi-name').focus();
  await page.keyboard.type('f jkdl g');
  await page.locator('#hi-topic').focus();
  await page.keyboard.press('f');
  expect(await hits(page)).toEqual([]);
  await expect(page.locator('#hi-name')).toHaveValue('f jkdl g');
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

test('7. 375px and 200% zoom: no sideways scroll, targets big enough, two drums at once', async ({ page, hasTouch, context }) => {
  await spy(page);
  // 200% zoom on a 1440px laptop is a 720px page; on a 375px phone it is 188px, below WCAG's 320px floor.
  for (const width of hasTouch ? [375, 320, 430] : [720, 512, 375]) {
    await page.setViewportSize({ width, height: 667 });
    await page.goto('/');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    for (const s of ['.steps', '[data-transport-play]', '[data-sound]', '#hi-name', '.pill--fill']) {
      const b = (await page.locator(s).first().boundingBox())!;
      expect(b.height, s).toBeGreaterThanOrEqual(44);
      expect(b.x + b.width, s).toBeLessThanOrEqual(width);
    }
  }
  if (!hasTouch) return;
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/');
  for (const p of PIECES) {
    const b = (await pad(page, p).boundingBox())!;
    expect(Math.min(b.width, b.height), p).toBeGreaterThanOrEqual(56);
  }
  await pad(page, 'tom').tap();
  const at = async (p: string) => { const b = (await pad(page, p).boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  const cdp = await context.newCDPSession(page);
  const [a, b] = [await at('ride'), await at('snare')];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...a, id: 1 }, { ...b, id: 2 }] });
  expect(await hits(page)).toEqual(expect.arrayContaining(['ride', 'snare']));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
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

test('10. reduced motion: still, fully visible, and still playable', async ({ page, hasTouch }) => {
  await spy(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await strike(page, 'crash', !!hasTouch);
  await expect.poll(() => sounds(page), { timeout: 8000 }).toBe(1);
  await page.locator('[data-transport-play]').click();
  await expect(page.locator('[data-now]')).toHaveText('Now playing: Groove · Drums');
  await page.waitForTimeout(900);
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  expect(await buzz(page)).toBe(0);
  expect(await page.evaluate(() => [...document.querySelectorAll('.reveal')].filter((e) => getComputedStyle(e).opacity !== '1').length)).toBe(0);
});

test('11. without JavaScript the kit is a picture and the setlist a list', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.getByRole('img', { name: /A drum kit/ })).toBeVisible();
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

test('14. the first hit waits for tuning and is never dropped', async ({ page, hasTouch }) => {
  await spy(page);
  await page.route('**/drums.*.js', async (r) => { await new Promise((ok) => setTimeout(ok, 700)); await r.continue(); });
  await page.goto('/');
  await strike(page, 'snare', !!hasTouch);
  await expect(page.locator('[data-tune]')).toHaveText('Tuning the kit…');
  await expect(page.locator('[data-tune]')).toBeVisible();
  await expect.poll(() => sounds(page)).toBe(1);
  await expect(page.locator('[data-tune]')).toBeHidden();
});

test('15. no audio: visuals still work and the page says why', async ({ page, hasTouch }) => {
  await spy(page);
  await page.addInitScript(() => { delete (window as { AudioContext?: unknown }).AudioContext; });
  await page.goto('/');
  await strike(page, 'snare', !!hasTouch);
  expect(await hits(page)).toContain('snare');
  await expect(page.locator('[data-note]')).toHaveText('Sound isn’t available in this browser.');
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
        if (e.closest('.kit__svg, .steps, .heat__grid, .legend')) continue;
        // Text on red is black.
        if (s.backgroundColor === RED && text && s.color !== BLACK) bad.push(`text on red isn't black ${name}`);
        // Green means live: the ticker, the live counter and dot, the last-commit time, the player's LED.
        if (text && s.color === GREEN && !e.closest('.ticker, .num--live, .live, [data-live]')) bad.push(`green text ${name}`);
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
  await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName('Builds AI systems and full-stack products in Mumbai.');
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
  await expect.poll(async () => (await hits(page)).includes('kick')).toBe(true);
  expect(await hits(page)).not.toContain('guitar');
  await pick('Both');
  await expect(page.locator('[data-now]')).toHaveText('Now playing: Groove · Both');
  await expect(live(page)).toHaveText('Playing groove, drums and guitar');
  await expect.poll(async () => (await hits(page)).includes('guitar')).toBe(true);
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
    cue: getComputedStyle(document.querySelector('.cue')!).display,
    hint: getComputedStyle(document.querySelector('.kit__hint')!).display,
  }));
  expect(state).toEqual({ animations: 0, loader: false, lettersGo: false, hidden: 0, marquee: 'wrap', dup: 'none', cue: 'none', hint: 'block' });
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
  await page.getByRole('link', { name: 'Open to internships' }).click();
  await page.goto('/work/omen/');
  await expect(page.locator('[data-loader]')).not.toBeAttached();
});
