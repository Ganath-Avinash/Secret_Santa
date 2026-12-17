'use strict';
/**
 * Pixel-measured text contrast in every weather state.
 * Text is hidden (and the decorative snow-cap canvas on the headline, which only overlays letter tops), the page is screenshotted behind each text element, and the element's
 * real text colour is compared with the mean and the worst (5th percentile) background pixel.
 *   node tests/e2e/contrast.cjs [--verbose]
 */
const { chromium, STATES, newPage, setWeather } = require('./lib.cjs');

const lum = (r, g, b) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const ratio = (a, b) => { const [h, l] = a > b ? [a, b] : [b, a]; return (h + 0.05) / (l + 0.05); };

async function collect(page) {
  return page.evaluate(() => {
    document.documentElement.style.scrollBehavior = 'auto';
    const out = []; let n = 0;
    document.querySelectorAll('[data-cx]').forEach((e) => e.removeAttribute('data-cx'));
    for (const el of document.querySelectorAll('header *, #top *')) {
      if (![...el.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim())) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none' || el.closest('[aria-hidden=true]') || el.closest('.sr-only')) continue;
      const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue;
      if (el.closest('ul#nav-links') && getComputedStyle(el.closest('ul#nav-links')).display === 'none') continue;
      el.setAttribute('data-cx', String(n));
      const fs = parseFloat(cs.fontSize), fw = parseInt(cs.fontWeight, 10);
      out.push({ i: n++, label: (el.textContent || '').trim().slice(0, 28), tag: el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : ''), color: cs.color, inset: [cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft].map((v, k) => parseFloat(v) + parseFloat([cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth][k])), large: fs >= 24 || (fs >= 18.66 && fw >= 700), fs });
    }
    return out;
  });
}

const decode = (page, b64) => page.evaluate(async (b64) => {
  const bmp = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob());
  const c = new OffscreenCanvas(bmp.width, bmp.height); const x = c.getContext('2d'); x.drawImage(bmp, 0, 0);
  const d = x.getImageData(0, 0, bmp.width, bmp.height).data; return Array.from(d);
}, b64);

async function measure(page, items) {
  await page.addStyleTag({ content: '*{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important}[data-snow-cap] canvas{visibility:hidden!important}' });
  const rows = [];
  for (const it of items) {
    const loc = page.locator(`[data-cx="${it.i}"]`);
    await loc.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(40);
    const box = await loc.boundingBox();
    if (!box) continue;
    const vp = page.viewportSize();
    const [it_, ir, ib, il] = it.inset;
    const bx = box.x + il, by = box.y + it_, bw = box.width - il - ir, bh = box.height - it_ - ib;
    const inNav = await loc.evaluate((e) => !!e.closest('header'));
    const x = Math.max(0, Math.floor(bx)), y0 = inNav ? Math.max(0, Math.floor(by)) : Math.max(58, Math.floor(by)); // clear of sticky nav
    const w = Math.min(vp.width - x, Math.ceil(bw)), h = Math.min(vp.height - y0, Math.ceil(by + bh - y0));
    if (w < 2 || h < 2) continue;
    const buf = await page.screenshot({ clip: { x, y: y0, width: w, height: h } });
    const px = await decode(page, buf.toString('base64'));
    const m = it.color.match(/[\d.]+/g).map(Number); const a = m[3] === undefined ? 1 : m[3];
    let sr = 0, sg = 0, sb = 0; const n = px.length / 4;
    for (let k = 0; k < px.length; k += 4) { sr += px[k]; sg += px[k + 1]; sb += px[k + 2]; }
    const mean = [sr / n, sg / n, sb / n];
    const t = [0, 1, 2].map((c) => m[c] * a + mean[c] * (1 - a));
    const lt = lum(...t); const rs = [];
    for (let k = 0; k < px.length; k += 4) rs.push(ratio(lt, lum(px[k], px[k + 1], px[k + 2])));
    rs.sort((p, q) => p - q);
    rows.push({ ...it, mean: ratio(lt, lum(...mean)), p5: rs[Math.floor(rs.length * 0.05)], min: rs[0] });
  }
  await page.evaluate(() => { document.querySelectorAll('style').forEach((s) => { if (s.textContent.startsWith('*{color:transparent')) s.remove(); }); });
  return rows;
}

async function run(browser, check, verbose = false) {
  for (const width of [1440, 375]) {
    const page = await newPage(browser, { width, height: width === 375 ? 740 : 900 });
    for (const id of STATES) {
      await setWeather(page, id);
      const pause = page.getByRole('button', { name: 'Pause animation' });
      if (await pause.count()) { if ((await pause.getAttribute('aria-pressed')) !== 'true') await pause.click(); await page.mouse.move(2, 2); await page.waitForTimeout(250); }
      const items = await collect(page);
      const rows = await measure(page, items);
      const bad = rows.filter((r) => { const need = r.large ? 3 : 4.5; return r.mean < need || r.p5 < need; });
      if (verbose) for (const r of rows) console.log(`   ${width} ${id} ${r.tag} "${r.label}" ${r.large ? 'L' : 'N'} mean=${r.mean.toFixed(1)} p5=${r.p5.toFixed(1)} min=${r.min.toFixed(1)}`);
      const worst = rows.reduce((a, r) => (r.p5 / (r.large ? 3 : 4.5) < a.p5 / (a.large ? 3 : 4.5) ? r : a), rows[0]);
      check(`contrast ${width}px ${id}: ${rows.length} text items`, bad.length === 0,
        bad.length ? bad.map((r) => `"${r.label}" (${r.tag}) mean ${r.mean.toFixed(2)} p5 ${r.p5.toFixed(2)} need ${r.large ? 3 : 4.5}`).join('; ') : `tightest "${worst.label}" mean ${worst.mean.toFixed(1)} p5 ${worst.p5.toFixed(1)}`);
    }
    await page.context().close();
  }
}
module.exports = { run };

if (require.main === module) {
  (async () => {
    const browser = await chromium.launch(); let fail = 0;
    await run(browser, (n, ok, d) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}  ${d}`); }, process.argv.includes('--verbose'));
    await browser.close(); process.exit(fail ? 1 : 0);
  })();
}
