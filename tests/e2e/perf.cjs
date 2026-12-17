'use strict';
/**
 * Performance probe: fps and worst frame under CPU throttle, CLS on load, JS heap growth.
 *   node tests/e2e/perf.cjs            (needs the dev server; reads window.__stageStats in dev)
 */
const { chromium, newPage, setWeather, measureFps } = require('./lib.cjs');

async function throttled(browser, { width, height, dsf, rate, id, settleMs = 4000, ms = 5000 }) {
  const page = await newPage(browser, { width, height, deviceScaleFactor: dsf, goto: false });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  await page.goto(require('./lib.cjs').BASE, { waitUntil: 'load' });
  await page.waitForTimeout(600);
  await setWeather(page, id, 1500);
  await page.waitForTimeout(settleMs);
  const r = await measureFps(page, ms);
  const st = await page.evaluate(() => window.__stageStats ? { tier: window.__stageStats.tier, avg: +window.__stageStats.avgFrameMs.toFixed(1) } : null);
  const buf = await page.evaluate(() => { const c = document.querySelector('canvas'); return `${c.width}x${c.height}`; });
  await page.context().close();
  return { ...r, ...st, buf };
}

async function cls(browser, width, height) {
  const page = await newPage(browser, { width, height, goto: false });
  await page.addInitScript(() => {
    window.__cls = 0; window.__shifts = [];
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) { window.__cls += e.value; window.__shifts.push(e.value); } }).observe({ type: 'layout-shift', buffered: true });
  });
  await page.goto(require('./lib.cjs').BASE, { waitUntil: 'load' });
  await page.waitForTimeout(5000);
  const v = await page.evaluate(() => ({ cls: +window.__cls.toFixed(4), n: window.__shifts.length }));
  await page.context().close();
  return v;
}

async function heap(browser, seconds = 20) {
  const page = await newPage(browser, { width: 1440, height: 900 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const samples = [];
  for (let i = 0; i <= seconds; i += 2) {
    await cdp.send('HeapProfiler.collectGarbage');
    const m = (await cdp.send('Performance.getMetrics')).metrics.find((x) => x.name === 'JSHeapUsedSize').value;
    samples.push(+(m / 1048576).toFixed(2));
    if (i % 6 === 0) await page.getByRole('radio', { name: ['Blizzard', 'Thundersnow', 'Aurora', 'Clear'][(i / 6) % 4] }).click();
    await page.waitForTimeout(2000);
  }
  await page.context().close();
  // least-squares slope, MB per sample interval (2 s)
  const n = samples.length, xs = samples.map((_, i) => i), mx = (n - 1) / 2, my = samples.reduce((a, b) => a + b) / n;
  const slope = xs.reduce((a, x, i) => a + (x - mx) * (samples[i] - my), 0) / xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  return { samples, slopeMBper10s: +(slope * 5).toFixed(3) };
}

module.exports = { throttled, cls, heap };

if (require.main === module) {
  (async () => {
    const b = await chromium.launch();
    console.log('CLS 1440', await cls(b, 1440, 900));
    console.log('CLS 375', await cls(b, 375, 740));
    for (const rate of [1, 4, 6]) for (const id of ['blizzard', 'thundersnow']) console.log(`desktop 1440x900 ${rate}x ${id}`, await throttled(b, { width: 1440, height: 900, dsf: 1, rate, id }));
    for (const id of ['blizzard', 'thundersnow']) console.log(`mobile 390x844@3x 4x ${id}`, await throttled(b, { width: 390, height: 844, dsf: 3, rate: 4, id }));
    console.log('heap', await heap(b));
    await b.close();
  })();
}
