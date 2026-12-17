/* axe-core audit of the lists, guides, shared list, white elephant, Secret Eidi, activity and invite routes.
   Usage: BASE=http://localhost:5196 node tests/a11y-app/axe-new.cjs  (mock mode) */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const BASE = process.env.BASE || 'http://localhost:5196';
const PW = 'santa-demo-2026';
const AXE = fs.readFileSync(path.join(__dirname, '../../node_modules/axe-core/axe.min.js'), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'];
const sizes = [[1440, 900, 'd'], [375, 812, 'm']];
const report = {};

async function signIn(page) {
  await page.goto(BASE + '/sign-in', { waitUntil: 'networkidle' });
  await page.getByLabel('Email').fill('asha@example.com'); await page.getByLabel('Password').fill(PW);
  await page.locator('form button[type=submit]').click();
  await page.waitForURL('**/groups', { timeout: 8000 });
}
async function go(page, route, signed) {
  if (!signed) await page.goto(BASE + route, { waitUntil: 'networkidle' }).catch(() => {});
  else { await page.evaluate((r) => { window.history.pushState({}, '', r); window.dispatchEvent(new PopStateEvent('popstate')); }, route); await page.waitForLoadState('networkidle').catch(() => {}); }
  await page.waitForTimeout(700);
}
async function axeRun(page) {
  await page.evaluate(AXE);
  return page.evaluate(async (tags) => {
    const r = await axe.run(document, { runOnly: { type: 'tag', values: tags } });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.map((n) => ({ target: n.target.join(' '), html: n.html.slice(0, 140), msg: (n.any[0] || n.all[0] || n.none[0] || {}).message })) }));
  }, TAGS);
}
async function createGroup(page, name, { elephant, occasion }) {
  await go(page, '/groups/new', true);
  await page.getByLabel('Group name').fill(name);
  await page.getByLabel('Lowest gift amount').fill('100'); await page.getByLabel('Highest gift amount').fill('500');
  await page.getByLabel('Wishlists due by').fill('2027-12-20'); await page.getByLabel('Draw date').fill('2027-12-21');
  if (occasion) await page.getByLabel('Occasion').selectOption(occasion);
  if (elephant) await page.getByLabel('White elephant').check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.waitForTimeout(800);
}
(async () => {
  const browser = await chromium.launch();
  for (const [w, h, tag] of sizes) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    const page = await ctx.newPage();
    const visit = async (label) => { report[`${tag} ${label}`] = await axeRun(page); };
    await go(page, '/s/DEMOLIST1', false); await visit('shared list anon');
    await signIn(page);
    for (const r of ['/lists', '/lists/new', '/lists/l_demo_birthday', '/following', '/guides', '/s/DEMOLIST1']) { await go(page, r, true); await visit('signed ' + r); }
    await go(page, '/lists', true);
    await page.getByRole('button', { name: /^Share / }).first().click().catch(() => {}); await page.waitForTimeout(300); await visit('/lists share open');
    // groups
    await createGroup(page, 'Audit Elephant ' + tag, { elephant: true });
    await visit('new elephant step 2 (invites)');
    await page.getByRole('button', { name: 'Show invite code and link' }).click(); await page.waitForTimeout(400); await visit('new elephant invite shown');
    await page.getByRole('button', { name: 'Continue' }).click(); await page.waitForTimeout(900);
    await visit('elephant group home');
    await page.getByRole('button', { name: 'Invite people' }).click().catch(() => {}); await page.waitForTimeout(300); await visit('elephant invite panel');
    const ann = page.getByLabel('Announcement'); if (await ann.count()) { await ann.fill('Bring a wrapped gift'); await page.getByRole('button', { name: 'Post announcement' }).click(); await page.waitForTimeout(500); await visit('elephant announcement posted'); }
    await createGroup(page, 'Audit Eidi ' + tag, { occasion: 'eid' });
    await visit('new eidi step 2');
    await page.getByRole('button', { name: 'Show invite code and link' }).click(); await page.waitForTimeout(400); await visit('new eidi invite shown');
    await page.getByRole('button', { name: 'Continue' }).click(); await page.waitForTimeout(600); await visit('new eidi step 3');
    await page.getByRole('button', { name: /Continue|Done|Finish|Skip/ }).first().click().catch(() => {}); await page.waitForTimeout(900); await visit('eidi group home');
    await page.getByRole('button', { name: 'Invite people' }).click().catch(() => {}); await page.waitForTimeout(300); await visit('eidi invite panel');
    await ctx.close();
  }
  await browser.close();
  fs.writeFileSync(path.join(__dirname, 'axe-new-report.json'), JSON.stringify(report, null, 1));
  let total = 0;
  for (const [k, v] of Object.entries(report)) { for (const x of v) { total += x.nodes.length; console.log(k, '|', x.id, x.impact, x.nodes.length, '|', x.nodes.slice(0, 2).map((n) => n.target + ' ' + n.msg).join(' ; ')); } }
  console.log('PAGES', Object.keys(report).length, 'TOTAL axe nodes', total);
})();
