'use strict';
/**
 * Reflow (320 px / 400% zoom), WCAG 1.4.12 text spacing, and target-size checks.
 * Exported run(browser, check) is used by audit.cjs; also runnable alone.
 */
const { chromium, newPage } = require('./lib.cjs');

const SPACING = '*{line-height:1.5!important;letter-spacing:.12em!important;word-spacing:.16em!important}p{margin-bottom:2em!important}';

function overflowReport() {
  const out = [];
  const vw = document.documentElement.clientWidth;
  if (document.documentElement.scrollWidth > vw + 1) out.push(`page scrollWidth ${document.documentElement.scrollWidth} > ${vw}`);
  for (const el of document.body.querySelectorAll('*')) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    const inCanvas = el.closest('canvas,[aria-hidden=true]');
    if (el.classList.contains('skip-link') || el.closest('.sr-only') || el.closest('[data-snow-cap]') && el.tagName === 'CANVAS') continue;
    const ownText = [...el.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
    // text or controls poking out of the viewport
    if (!inCanvas && ownText && (r.right > vw + 1 || r.left < -1)) out.push(`offscreen ${el.tagName}.${String(el.className).slice(0, 30)} "${el.textContent.trim().slice(0, 20)}" l=${Math.round(r.left)} r=${Math.round(r.right)}`);
    // clipped content
    if (/hidden|clip/.test(cs.overflowX + cs.overflowY) && !inCanvas) {
      if (el.scrollWidth > el.clientWidth + 1 && /hidden|clip/.test(cs.overflowX) && ownText) out.push(`clipped-x ${el.tagName}.${String(el.className).slice(0, 30)} ${el.scrollWidth}>${el.clientWidth}`);
      if (el.scrollHeight > el.clientHeight + 1 && /hidden|clip/.test(cs.overflowY) && ownText && !el.closest('#top')) out.push(`clipped-y ${el.tagName}.${String(el.className).slice(0, 30)} ${el.scrollHeight}>${el.clientHeight}`);
    }
  }
  return out;
}

function overlapReport() {
  // text blocks of siblings should not overlap vertically in normal flow
  const out = [];
  const blocks = [...document.querySelectorAll('main h1,main h2,main h3,main p,main li,main summary,main button,main a,main dt,main dd')].filter((e) => !e.closest('[aria-hidden=true]') && !e.closest('details:not([open]):not(summary)') || e.tagName === 'SUMMARY').filter((e) => getComputedStyle(e).position !== 'absolute');
  const rects = blocks.map((e) => ({ e, r: e.getBoundingClientRect() })).filter((x) => x.r.width > 0 && x.r.height > 0);
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
    const a = rects[i], b = rects[j];
    if (a.e.contains(b.e) || b.e.contains(a.e)) continue;
    const ox = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), oy = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
    if (ox > 3 && oy > 3) out.push(`${a.e.tagName}"${a.e.textContent.trim().slice(0, 14)}" overlaps ${b.e.tagName}"${b.e.textContent.trim().slice(0, 14)}" (${Math.round(ox)}x${Math.round(oy)})`);
  }
  return out.slice(0, 6);
}

function targets() {
  const rows = [];
  for (const el of document.querySelectorAll('a[href], button, [role=radio], summary, [role=switch], input, select, textarea')) {
    const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    if (el.closest('ul#nav-links') && getComputedStyle(el.closest('ul#nav-links')).display === 'none') continue;
    const r = el.getBoundingClientRect(); if (r.width === 0) continue;
    rows.push({ name: (el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 24), w: Math.round(r.width), h: Math.round(r.height), skip: el.classList.contains('skip-link') });
  }
  return rows;
}

async function run(browser, check) {
  // 320 px reflow / 400% zoom, with and without the text-spacing override
  for (const [w, h] of [[320, 640], [320, 256]]) {
    const page = await newPage(browser, { width: w, height: h });
    await page.evaluate(() => (document.documentElement.style.scrollBehavior = 'auto'));
    await page.getByRole('button', { name: 'Menu' }).click();
    const open = await page.evaluate(overflowReport);
    check(`reflow ${w}x${h} (menu open): no horizontal scroll or clipped text`, open.length === 0, open.slice(0, 5).join('; '));
    await page.keyboard.press('Escape');
    await page.addStyleTag({ content: SPACING });
    await page.waitForTimeout(300);
    const sp = await page.evaluate(overflowReport);
    check(`text-spacing ${w}x${h}: no loss or clipping`, sp.length === 0, sp.slice(0, 5).join('; '));
    const ov = await page.evaluate(overlapReport);
    check(`text-spacing ${w}x${h}: no overlapping text blocks`, ov.length === 0, ov.join('; '));
    await page.context().close();
  }
  for (const w of [375, 1440]) {
    const page = await newPage(browser, { width: w, height: 800 });
    await page.addStyleTag({ content: SPACING });
    await page.waitForTimeout(300);
    const sp = await page.evaluate(overflowReport);
    check(`text-spacing ${w}px: no loss or clipping`, sp.length === 0, sp.slice(0, 5).join('; '));
    const ov = await page.evaluate(overlapReport);
    check(`text-spacing ${w}px: no overlapping text blocks`, ov.length === 0, ov.join('; '));
    await page.context().close();
  }
  // target size, desktop and mobile (with menu open to include nav links)
  for (const w of [1440, 375]) {
    const page = await newPage(browser, { width: w, height: 800 });
    if (w < 768) await page.getByRole('button', { name: 'Menu' }).click();
    const t = (await page.evaluate(targets)).filter((x) => !x.skip);
    const under24 = t.filter((x) => x.w < 24 || x.h < 24), under44 = t.filter((x) => x.w < 44 || x.h < 44);
    check(`target size ${w}px: ${t.length} controls all >= 24 px`, under24.length === 0, under24.map((x) => `${x.name} ${x.w}x${x.h}`).join('; '));
    check(`target size ${w}px: all >= 44 px (house goal)`, under44.length === 0, under44.map((x) => `${x.name} ${x.w}x${x.h}`).join('; '));
    await page.context().close();
  }
}
module.exports = { run };

if (require.main === module) {
  (async () => {
    const browser = await chromium.launch(); let fail = 0;
    await run(browser, (n, ok, d) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}  ${d}`); });
    await browser.close(); process.exit(fail ? 1 : 0);
  })();
}
