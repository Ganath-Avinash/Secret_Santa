const { chromium } = require('playwright');
const fs = require('fs');
const BASE = 'http://localhost:5198';
const PW = 'santa-demo-2026';
const pub = ['/', '/about', '/sign-in', '/sign-up', '/verify', '/reset', '/join/NORTHPOLE1'];
const priv = ['/groups', '/groups/new', '/groups/g_demo_family', '/groups/g_demo_family/wishlist', '/groups/g_demo_family/reveal', '/groups/g_demo_family/messages', '/groups/g_demo_family/gift', '/groups/g_demo_office'];
const sizes = [[1440, 900, 'd'], [375, 812, 'm']];

const probe = () => {
  const out = { issues: [] };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const parse = (s) => { const m = s.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p[3] ?? 1]; };
  const bgOf = (el) => { let stack = []; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c[3] > 0) { stack.push(c); if (c[3] >= 1) break; } } let base = [255, 255, 255]; for (const c of stack.reverse()) base = base.map((b, i) => Math.round(c[i] * c[3] + b * (1 - c[3]))); return base; };
  const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const desc = (e) => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + '[' + (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 28) + ']';
  // contrast
  const seen = new Set();
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n; while ((n = w.nextNode())) {
    if (!n.textContent.trim()) continue; const el = n.parentElement; if (!vis(el) || el.closest('canvas,script,style')) continue;
    const cs = getComputedStyle(el); const fg = parse(cs.color); if (!fg) continue;
    const bg = bgOf(el); const a = fg[3]; const f = [0, 1, 2].map((i) => Math.round(fg[i] * a + bg[i] * (1 - a)));
    const L1 = lum(f), L2 = lum(bg); const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    const px = parseFloat(cs.fontSize); const large = px >= 24 || (px >= 18.66 && +cs.fontWeight >= 700);
    const need = large ? 3 : 4.5; const key = desc(el) + ratio.toFixed(2);
    if (ratio < need && !seen.has(key)) { seen.add(key); out.issues.push(`contrast ${ratio.toFixed(2)}<${need} ${desc(el)} fg=${f} bg=${bg} ${px}px`); }
  }
  // background-image under text warning
  document.querySelectorAll('canvas').forEach((c) => { if (vis(c)) out.issues.push('info: canvas present ' + c.className); });
  // touch targets
  document.querySelectorAll('button,a[href],input:not([type=hidden]),select,textarea,[role=button],[role=tab],[role=radio]').forEach((e) => {
    if (!vis(e)) return; const r = e.getBoundingClientRect(); const isInline = e.tagName === 'A' && getComputedStyle(e).display === 'inline' && e.closest('p,li');
    const lab = e.closest('label'); const rr = (e.type === 'checkbox' || e.type === 'radio') && lab ? lab.getBoundingClientRect() : r;
    if ((rr.height < 44 || rr.width < 44) && !isInline) out.issues.push(`target ${Math.round(rr.width)}x${Math.round(rr.height)} ${desc(e)}`);
  });
  // overflow
  const de = document.documentElement; if (de.scrollWidth > de.clientWidth) out.issues.push(`h-overflow scrollWidth ${de.scrollWidth} > ${de.clientWidth}`);
  // headings
  const hs = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].filter(vis).map((h) => +h.tagName[1]);
  out.headings = hs.join(',');
  if (hs.filter((x) => x === 1).length !== 1) out.issues.push('h1 count ' + hs.filter((x) => x === 1).length);
  for (let i = 1; i < hs.length; i++) if (hs[i] - hs[i - 1] > 1) out.issues.push(`heading skip h${hs[i - 1]}->h${hs[i]}`);
  // landmarks
  if (!document.querySelector('main,[role=main]')) out.issues.push('no main landmark');
  if (!document.querySelector('nav,[role=navigation]')) out.issues.push('no nav landmark');
  if (!document.querySelector('a[href^="#"]')) out.issues.push('no skip link');
  if (!document.title) out.issues.push('no title'); out.title = document.title;
  if (!document.documentElement.lang) out.issues.push('no html lang');
  // labels
  document.querySelectorAll('input:not([type=hidden]),select,textarea').forEach((e) => {
    if (!vis(e)) return; const name = e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || (e.labels && e.labels.length);
    if (!name) out.issues.push('unlabelled ' + desc(e));
  });
  document.querySelectorAll('button,a[href]').forEach((e) => { if (vis(e) && !(e.textContent.trim() || e.getAttribute('aria-label') || e.getAttribute('title') || e.querySelector('img[alt]'))) out.issues.push('no accessible name ' + desc(e)); });
  document.querySelectorAll('img').forEach((e) => { if (!e.hasAttribute('alt')) out.issues.push('img no alt ' + e.src.slice(-30)); });
  const ids = {}; document.querySelectorAll('[id]').forEach((e) => { ids[e.id] = (ids[e.id] || 0) + 1; }); Object.entries(ids).forEach(([k, v]) => v > 1 && out.issues.push('dup id ' + k));
  // small text
  const small = new Set(); const w2 = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); while ((n = w2.nextNode())) { if (!n.textContent.trim()) continue; const el = n.parentElement; if (!vis(el)) continue; const px = parseFloat(getComputedStyle(el).fontSize); if (px < 12) small.add(px); }
  if (small.size) out.issues.push('font <12px: ' + [...small]);
  out.fonts = getComputedStyle(document.body).fontFamily.slice(0, 80);
  return out;
};

(async () => {
  const browser = await chromium.launch();
  const report = {};
  for (const [w, h, tag] of sizes) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    const page = await ctx.newPage();
    const errs = []; page.on('console', (m) => m.type() === 'error' && errs.push(m.text().slice(0, 100))); page.on('pageerror', (e) => errs.push('pageerror ' + e.message.slice(0, 100)));
    const visit = async (route, signed) => {
      await page.goto(BASE + route, { waitUntil: 'networkidle' }).catch(() => {}); await page.waitForTimeout(500);
      const name = (signed ? 'p' : 'u') + route.replace(/[\/]/g, '_') + '.' + tag;
      await page.screenshot({ path: `tests/a11y-app/shots/${name}.png`, fullPage: true });
      const r = await page.evaluate(probe);
      // keyboard
      const order = []; await page.evaluate(() => document.activeElement && document.activeElement.blur());
      let noFocus = [];
      for (let i = 0; i < 14; i++) { await page.keyboard.press('Tab'); const info = await page.evaluate(() => { const e = document.activeElement; if (!e || e === document.body) return null; const cs = getComputedStyle(e); const ol = cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0; const bs = cs.boxShadow !== 'none'; return { d: e.tagName.toLowerCase() + '[' + (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 18) + ']', ok: ol || bs, y: Math.round(e.getBoundingClientRect().top) }; }); if (!info) break; order.push(info.d); if (!info.ok) noFocus.push(info.d); }
      r.tab = order.join(' > '); if (noFocus.length) r.issues.push('no visible focus: ' + noFocus.join(','));
      r.errs = errs.splice(0);
      report[`${tag} ${signed ? 'P' : 'U'} ${route}`] = r;
    };
    for (const r of pub) await visit(r, false);
    await page.goto(BASE + '/sign-in', { waitUntil: 'networkidle' });
    await page.getByLabel('Email').fill('asha@example.com'); await page.getByLabel('Password').fill(PW);
    await page.locator('form button[type=submit]').click(); await page.waitForURL('**/groups', { timeout: 5000 }).catch(() => {});
    for (const r of priv) await visit(r, true);
    await ctx.close();
  }
  // reduced motion
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const p = await ctx.newPage(); await p.goto(BASE + '/', { waitUntil: 'networkidle' });
  report.reduced = await p.evaluate(() => { let anim = 0, trans = 0; document.querySelectorAll('*').forEach((e) => { const s = getComputedStyle(e); if (s.animationName !== 'none' && parseFloat(s.animationDuration) > 0.01) anim++; }); return { runningAnimations: document.getAnimations().length, animEls: anim, canvases: document.querySelectorAll('canvas').length }; });
  const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 } }); const p2 = await ctx2.newPage(); await p2.goto(BASE + '/', { waitUntil: 'networkidle' });
  report.normal = await p2.evaluate(() => ({ runningAnimations: document.getAnimations().length }));
  await browser.close();
  fs.writeFileSync('tests/a11y-app/report.json', JSON.stringify(report, null, 1));
  for (const [k, v] of Object.entries(report)) { if (!v.issues) { console.log(k, JSON.stringify(v)); continue; } console.log('##', k, '| h:', v.headings, '| title:', v.title); v.issues.forEach((i) => console.log('  -', i)); if (v.errs.length) console.log('  errs', v.errs.join(' ; ')); console.log('  tab:', v.tab); }
})();
