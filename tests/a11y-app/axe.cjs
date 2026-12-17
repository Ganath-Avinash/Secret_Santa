/* Real axe-core audit. Usage: BASE=http://localhost:5197 node tests/a11y-app/axe.cjs */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const BASE = process.env.BASE || 'http://localhost:5197';
const PW = 'santa-demo-2026';
const AXE = fs.readFileSync(path.join(__dirname, '../../node_modules/axe-core/axe.min.js'), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'];
const G = '/groups/g_demo_family';
const pub = ['/', '/about', '/sign-in', '/sign-up', '/verify', '/reset', '/join/NORTHPOLE1'];
const priv = ['/groups', '/groups/new', G, G + '/wishlist', G + '/reveal', G + '/messages', G + '/gift', G + '/ideas', '/groups/g_demo_office', '/pods', '/account'];
const sizes = [[1440, 900, 'd'], [375, 812, 'm']];

async function signIn(page, email) {
  await page.goto(BASE + '/sign-in', { waitUntil: 'networkidle' });
  await page.getByLabel('Email').fill(email); await page.getByLabel('Password').fill(PW);
  await page.locator('form button[type=submit]').click();
  await page.waitForURL('**/groups', { timeout: 8000 });
}
// The mock session lives in memory, so signed-in routes are reached by client-side navigation (no reload).
async function go(page, route, signed) {
  if (!signed) { await page.goto(BASE + route, { waitUntil: 'networkidle' }).catch(() => {}); }
  else { await page.evaluate((r) => { window.history.pushState({}, '', r); window.dispatchEvent(new PopStateEvent('popstate')); }, route); await page.waitForLoadState('networkidle').catch(() => {}); }
  await page.waitForTimeout(700);
  if (signed && !page.url().endsWith(route)) throw new Error('navigation to ' + route + ' ended at ' + page.url());
}
async function axeRun(page) {
  await page.evaluate(AXE);
  return page.evaluate(async (tags) => {
    const r = await axe.run(document, { runOnly: { type: 'tag', values: tags } });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.map((n) => ({ target: n.target.join(' '), html: n.html.slice(0, 140), msg: (n.any[0] || n.all[0] || n.none[0] || {}).message })) }));
  }, TAGS);
}
(async () => {
  const browser = await chromium.launch();
  const report = { axe: {}, keyboard: {}, zoom: {} };
  for (const [w, h, tag] of sizes) {
    for (const who of ['asha@example.com', 'ravi@example.com']) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h } });
      const page = await ctx.newPage();
      let signed = false;
      const visit = async (route, label) => {
        await go(page, route, signed);
        report.axe[`${tag} ${label} ${route}`] = await axeRun(page);
      };
      if (who.startsWith('asha')) { for (const r of pub) await visit(r, 'anon'); }
      await signIn(page, who); signed = true;
      const label = who.startsWith('asha') ? 'organiser' : 'member';
      for (const r of (label === 'organiser' ? priv : [G, '/groups/g_demo_office', G + '/wishlist', G + '/reveal', G + '/gift'])) await visit(r, label);
      await ctx.close();
    }
  }
  // keyboard-only flows
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    const log = [];
    const tabTo = async (pred, max = 40) => { for (let i = 0; i < max; i++) { await page.keyboard.press('Tab'); if (await page.evaluate(pred)) return true; } return false; };
    await page.goto(BASE + '/sign-in', { waitUntil: 'networkidle' });
    const okE = await tabTo(() => document.activeElement?.type === 'email'); await page.keyboard.type('asha@example.com');
    const okP = await tabTo(() => document.activeElement?.type === 'password'); await page.keyboard.type(PW);
    await page.keyboard.press('Enter'); await page.waitForURL('**/groups', { timeout: 8000 }).catch(() => {});
    log.push({ step: 'sign-in by keyboard', reachedEmail: okE, reachedPassword: okP, url: page.url(), pass: page.url().endsWith('/groups') });
    await go(page, '/groups/new', true);
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    const fields = []; const vals = { 'Group name': 'Keyboard Group', 'Lowest gift amount': '100', 'Highest gift amount': '500', 'Wishlists due by': '12302026', 'Draw date': '12312026' };
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press('Tab');
      const info = await page.evaluate(() => { const e = document.activeElement; if (!e || e === document.body) return null; const cs = getComputedStyle(e); return { tag: e.tagName.toLowerCase(), label: (e.labels && e.labels[0] ? e.labels[0].textContent : e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 30), visibleFocus: (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || cs.boxShadow !== 'none', main: !!e.closest('main') }; });
      if (!info) break; fields.push(info);
      if (info.main && vals[info.label]) await page.keyboard.type(vals[info.label]);
      if (info.tag === 'button' && info.label === 'Continue') { await page.keyboard.press('Enter'); await page.waitForTimeout(800); break; }
    }
    log.push({ step: 'group-new step 1 by keyboard', seq: fields.map((f) => f.tag + ':' + f.label).join(' > '), noVisibleFocus: fields.filter((f) => !f.visibleFocus).map((f) => f.label), advanced: await page.evaluate(() => /Step 2 of 3/.test(document.body.innerText)) });
    // step 2: skip invites -> show code, then continue
    const step2 = [];
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      const info = await page.evaluate(() => { const e = document.activeElement; if (!e || e === document.body) return null; const cs = getComputedStyle(e); return { tag: e.tagName.toLowerCase(), label: (e.labels && e.labels[0] ? e.labels[0].textContent : e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 30), visibleFocus: (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || cs.boxShadow !== 'none' }; });
      if (!info) break; step2.push(info);
      if (info.tag === 'button' && /invite/i.test(info.label)) { await page.keyboard.press('Enter'); await page.waitForTimeout(500); }
      if (info.tag === 'button' && /^(Continue|Next|Done)/i.test(info.label)) { await page.keyboard.press('Enter'); await page.waitForTimeout(600); break; }
    }
    log.push({ step: 'group-new step 2 by keyboard', seq: step2.map((f) => f.tag + ':' + f.label).join(' > '), noVisibleFocus: step2.filter((f) => !f.visibleFocus).map((f) => f.label), advanced: await page.evaluate(() => /Step 3 of 3/.test(document.body.innerText)) });
    report.keyboard = log; await ctx.close();
  }
  // 200% zoom reflow: emulate 1280px viewport at 2x => 640 CSS px, plus 320 CSS px (WCAG 1.4.10)
  {
    for (const [vw, label] of [[640, '200% of 1280'], [320, '400% of 1280 (320 css px)']]) {
      const ctx = await browser.newContext({ viewport: { width: vw, height: 800 } });
      const page = await ctx.newPage();
      let signed = false;
      const run = async (route) => { await go(page, route, signed); return page.evaluate(() => { const de = document.documentElement; const wide = [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); return r.right > de.clientWidth + 1 && r.width > 0 && !e.closest('[aria-hidden=true],canvas') && getComputedStyle(e).position !== 'fixed'; }).slice(0, 4).map((e) => e.tagName.toLowerCase() + '.' + String(e.className).slice(0, 40)); return { overflowX: de.scrollWidth > de.clientWidth, scrollWidth: de.scrollWidth, clientWidth: de.clientWidth, wide }; }); };
      const rows = {};
      for (const r of pub) rows[r] = await run(r);
      await signIn(page, 'asha@example.com'); signed = true;
      for (const r of priv) rows[r] = await run(r);
      report.zoom[label] = rows; await ctx.close();
    }
  }
  await browser.close();
  fs.writeFileSync(path.join(__dirname, 'axe-report.json'), JSON.stringify(report, null, 1));
  let total = 0; const byRule = {};
  for (const [k, v] of Object.entries(report.axe)) { for (const x of v) { total += x.nodes.length; byRule[x.id] = (byRule[x.id] || 0) + x.nodes.length; console.log(k, x.id, x.impact, x.nodes.length, '|', x.nodes.slice(0, 2).map((n) => n.target).join(' ; ')); } }
  console.log('TOTAL axe nodes', total, JSON.stringify(byRule));
  console.log('KEYBOARD', JSON.stringify(report.keyboard, null, 1));
  for (const [l, rows] of Object.entries(report.zoom)) for (const [r, v] of Object.entries(rows)) if (v.overflowX || v.wide.length) console.log('ZOOM', l, r, JSON.stringify(v));
})();
