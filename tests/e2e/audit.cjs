'use strict';
/**
 * Regression audit. Plain node, not vitest.
 *   npx vite --port 5190 &   node tests/e2e/audit.cjs
 * Env: BASE_URL (default http://localhost:5190/), AUDIT_FAST=1 to skip 7-state axe sweep at 375.
 * Exits 1 on any failure.
 */
const { chromium, BASE, STATES, newPage, setWeather, runAxe, measureFps } = require('./lib.cjs');

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); };

async function axeSweep(browser) {
  for (const width of [1440, 375]) {
    const page = await newPage(browser, { width, height: width === 375 ? 740 : 900 });
    for (const id of STATES) {
      await setWeather(page, id);
      const v = await runAxe(page);
      check(`axe ${width}px ${id}`, v.length === 0, v.length ? JSON.stringify(v) : '');
    }
    await page.context().close();
  }
}

async function keyboard(browser) {
  for (const width of [1440, 375]) {
    const page = await newPage(browser, { width, height: width === 375 ? 740 : 900 });
    const seen = [];
    let trapped = false, bad = [];
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab');
      await page.waitForTimeout(60);
      await page.evaluate(() => new Promise((r) => { let n = 0, y = -1; const t = () => { if (scrollY === y && ++n > 3) r(); else { n = scrollY === y ? n : 0; y = scrollY; requestAnimationFrame(t); } }; t(); }));
      const s = await page.evaluate(() => {
        const e = document.activeElement;
        if (!e || e === document.body) return null;
        const r = e.getBoundingClientRect(), cs = getComputedStyle(e), nav = document.querySelector('header').getBoundingClientRect();
        const ring = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2) || (cs.boxShadow !== 'none' && /\d+px/.test(cs.boxShadow));
        const inNav = !!e.closest('header');
        return { name: (e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 28), ring, inNav, hidden: !inNav && (r.top < nav.bottom - 1 || r.bottom > innerHeight + 1) && !e.classList.contains('skip-link'), key: e.tagName + ':' + (e.textContent || '').slice(0, 20) };
      });
      if (!s) break;
      if (seen.includes(s.key) && seen.filter((k) => k === s.key).length > 1) { trapped = true; break; }
      seen.push(s.key);
      if (!s.ring) bad.push('no ring: ' + s.name);
      if (s.hidden) bad.push('hidden/obscured: ' + s.name);
    }
    check(`keyboard ${width}px: ${seen.length} stops, rings visible, never obscured by sticky nav`, bad.length === 0 && !trapped, bad.join('; '));
    check(`keyboard ${width}px: no trap (Tab leaves page)`, !trapped);
    const radios = await page.evaluate(() => [...document.querySelectorAll('[role=radio]')].filter((r) => r.tabIndex === 0).length);
    check(`keyboard ${width}px: radiogroup is one tab stop`, radios === 1, `tabbable radios=${radios}`);
    await page.context().close();
  }

  const page = await newPage(browser, { width: 1440 });
  // skip link
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(700);
  const skip = await page.evaluate(() => ({ hash: location.hash, top: document.getElementById('main').getBoundingClientRect().top }));
  check('skip link moves to #main', skip.hash === '#main', JSON.stringify(skip));
  // arrow keys
  await page.getByRole('radio', { name: 'Snowfall' }).focus();
  await page.keyboard.press('ArrowRight');
  const checkedAfter = await page.evaluate(() => document.querySelector('[role=radio][aria-checked=true]').textContent.trim());
  check('arrow key selects next weather', checkedAfter === 'Blizzard', checkedAfter);
  await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft');
  check('arrow left wraps/steps back', (await page.getByRole('radio', { name: 'Flurry' }).getAttribute('aria-checked')) === 'true');
  // pause
  const pause = page.getByRole('button', { name: 'Pause animation' });
  await pause.focus(); await page.keyboard.press('Enter');
  check('Pause button toggles aria-pressed via keyboard', (await pause.getAttribute('aria-pressed')) === 'true');
  await pause.press('Space');
  check('Pause toggles back with Space', (await pause.getAttribute('aria-pressed')) === 'false');
  // anchor jumps clear the sticky nav
  for (const [name, id] of [['How it works', 'how'], ['Privacy', 'privacy'], ['Rules', 'rules'], ['Built on AWS', 'aws'], ['FAQ', 'faq']]) {
    await page.locator('header').getByRole('link', { name }).click();
    await page.waitForTimeout(1500);
    const t = await page.evaluate((id) => { const h = document.getElementById(id).querySelector('h2'); return Math.round((h || document.getElementById(id)).getBoundingClientRect().top); }, id);
    check(`nav anchor #${id} heading clear of nav`, t >= 56, `top=${t}`);
  }
  await page.context().close();

  // mobile menu escape
  const m = await newPage(browser, { width: 375, height: 740 });
  const menu = m.getByRole('button', { name: 'Menu' });
  await menu.click();
  const opened = (await menu.getAttribute('aria-expanded')) === 'true';
  await m.keyboard.press('Escape');
  check('Escape closes mobile nav and refocuses toggle', opened && (await menu.getAttribute('aria-expanded')) === 'false' && (await m.evaluate(() => document.activeElement.textContent.trim())) === 'Menu');
  await m.context().close();
}

async function reducedMotion(browser) {
  const page = await newPage(browser, { width: 1440, reducedMotion: 'reduce' });
  const info = await page.evaluate(() => ({ pause: !!document.querySelector('[aria-pressed]') && [...document.querySelectorAll('button')].some((b) => /Pause animation/.test(b.textContent)), cycle: !!document.querySelector('[role=switch]'), reveal: [...document.querySelectorAll('.hero-reveal')].map((e) => getComputedStyle(e).animationName + '/' + getComputedStyle(e).animationDuration) }));
  check('reduced motion: no pause/auto-cycle controls, reveal disabled', !info.pause && !info.cycle && info.reveal.every((r) => r.startsWith('none') || /0\.01ms|^none/.test(r) || r.includes('0.01ms')), JSON.stringify(info));
  const before = await page.locator('canvas').first().evaluate((c) => c.toDataURL());
  await page.waitForTimeout(2500);
  const after = await page.locator('canvas').first().evaluate((c) => c.toDataURL());
  check('reduced motion: canvas is static', before === after);
  const t0 = await page.getByText(/Now showing/).locator('xpath=following-sibling::p[1]').innerText();
  await page.waitForTimeout(4000);
  const t1 = await page.getByText(/Now showing/).locator('xpath=following-sibling::p[1]').innerText();
  check('reduced motion: no auto cycle', t0 === t1, t0 + ' -> ' + t1);
  await page.getByRole('radio', { name: 'Blizzard' }).click();
  await page.waitForTimeout(800);
  const bz = await page.evaluate(() => document.querySelector('[role=radio][aria-checked=true]').textContent.trim());
  const c2 = await page.locator('canvas').first().evaluate((c) => c.toDataURL());
  check('reduced motion: switcher still works (state + repaint)', bz === 'Blizzard' && c2 !== after);
  const c3a = await page.locator('canvas').first().evaluate((c) => c.toDataURL());
  await page.waitForTimeout(1500);
  const c3b = await page.locator('canvas').first().evaluate((c) => c.toDataURL());
  check('reduced motion: blizzard canvas still static', c3a === c3b);
  const anim = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && a.effect && a.effect.getComputedTiming().iterations === Infinity).length);
  check('reduced motion: no infinite CSS animations', anim === 0, `running=${anim}`);
  await page.context().close();
}

async function fpsFloor(browser) {
  for (const id of ['blizzard', 'thundersnow']) {
    const page = await newPage(browser, { width: 1440 });
    await setWeather(page, id, 1500);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await page.waitForTimeout(3000); // let the governor settle
    const r = await measureFps(page, 4000);
    check(`fps floor ${id} @4x CPU throttle >= 30`, r.fps >= 30, JSON.stringify(r));
    await page.context().close();
  }
}

(async () => {
  const browser = await chromium.launch();
  try {
    await keyboard(browser);
    await reducedMotion(browser);
    await axeSweep(browser);
    await fpsFloor(browser);
  } finally { await browser.close(); }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed against ${BASE}`);
  process.exit(failed.length ? 1 : 0);
})();
