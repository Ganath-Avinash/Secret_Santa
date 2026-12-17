'use strict';
// Shared helpers for the plain-node audit scripts. Needs a running server (BASE_URL, default :5190).
const path = require('path');
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('/opt/node-tools/node_modules/playwright')); }

const BASE = process.env.BASE_URL || 'http://localhost:5190/';
const AXE = path.join(__dirname, '../../node_modules/axe-core/axe.min.js');
const STATES = ['clear', 'flurry', 'snowfall', 'blizzard', 'thundersnow', 'aurora', 'sunrise'];
const LABEL = { clear: 'Clear', flurry: 'Flurry', snowfall: 'Snowfall', blizzard: 'Blizzard', thundersnow: 'Thundersnow', aurora: 'Aurora', sunrise: 'Sunrise' };

async function newPage(browser, opts = {}) {
  const { width = 1440, height = 900, reducedMotion, deviceScaleFactor = 1, goto = true } = opts;
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor, reducedMotion: reducedMotion || 'no-preference' });
  const page = await ctx.newPage();
  if (goto) { await page.goto(BASE, { waitUntil: 'load' }); await page.waitForTimeout(600); }
  return page;
}

/** Pick a weather via its radio, then wait for the 4 s blend to settle. */
async function setWeather(page, id, settle = 4600) {
  await page.getByRole('radio', { name: LABEL[id] }).click();
  await page.mouse.move(2, 2);
  await page.waitForTimeout(settle);
}

async function runAxe(page) {
  await page.addScriptTag({ path: AXE });
  return page.evaluate(async () => {
    const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] } });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.slice(0, 4).map((n) => n.target.join(' ') + ' :: ' + (n.failureSummary || '').split('\n').slice(0, 3).join(' | ')) }));
  });
}

/** Measure rAF frame times over `ms`. Returns {fps, worst, p95, frames}. */
async function measureFps(page, ms = 5000) {
  return page.evaluate((ms) => new Promise((res) => {
    const t = []; let last = performance.now(); const end = last + ms;
    const tick = (now) => { t.push(now - last); last = now; if (now < end) requestAnimationFrame(tick); else {
      const s = t.slice(1).sort((a, b) => a - b); const sum = s.reduce((a, b) => a + b, 0);
      res({ fps: +(1000 * s.length / sum).toFixed(1), worst: +s[s.length - 1].toFixed(1), p95: +s[Math.floor(s.length * 0.95)].toFixed(1), frames: s.length });
    } };
    requestAnimationFrame(tick);
  }), ms);
}

module.exports = { chromium, BASE, STATES, LABEL, newPage, setWeather, runAxe, measureFps };
