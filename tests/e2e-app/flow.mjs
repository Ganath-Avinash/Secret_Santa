// End-to-end journey on the mock API, driven through the real UI with Playwright.
// Run:  npx vite --port 5199 &   then   node tests/e2e-app/flow.mjs   (BASE=http://localhost:5199 by default)
// Output: PASS/FAIL log on stdout, screenshots in tests/e2e-app/shots/, report in tests/e2e-app/last-run.json
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = path.join(HERE, 'shots');
const BASE = process.env.BASE || 'http://localhost:5199';
const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 375, height: 812 };
fs.mkdirSync(SHOTS, { recursive: true });
for (const f of fs.readdirSync(SHOTS)) fs.rmSync(path.join(SHOTS, f));

// 1x1 PNG used as the "order screenshot"
const PROOF = path.join(HERE, 'proof.png');
fs.writeFileSync(PROOF, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));

const RUN = Date.now().toString(36);
const PASSWORD = 'Sup3rSecret!';
const users = ['Olive', 'Bram', 'Cleo', 'Dax'].map((n) => ({
  name: n, email: `${n.toLowerCase()}.${RUN}@example.com`, display: `${n} Display`, address: `${n} Lane 1\nTownsville 560001`,
}));
const [org, ...members] = users;

const results = [];
const bugs = [];
const consoleErrors = [];
const log = (ok, name, detail = '') => { results.push({ ok, name, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`); };
const bug = (where, text) => { bugs.push({ where, text }); console.log(`BUG   [${where}] ${text}`); };
const note = (text) => { bugs.push({ where: 'note', text }); console.log(`NOTE  ${text}`); };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: DESKTOP });
const page = await ctx.newPage();
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') consoleErrors.push(`${m.type()}: ${m.text()} @ ${page.url()}`); });
page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message} @ ${page.url()}`));
page.on('requestfailed', (r) => { if (!r.url().includes('fonts')) consoleErrors.push(`requestfailed: ${r.url()}`); });

let shotN = 0;
async function shot(name) {
  shotN += 1;
  const base = `${String(shotN).padStart(2, '0')}-${name}`;
  for (const [tag, vp] of [['1440', DESKTOP], ['375', MOBILE]]) {
    await page.setViewportSize(vp);
    await page.waitForTimeout(250);
    if (tag === '375') {
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (over > 1) bug(name, `Horizontal overflow of ${over}px at 375px width`);
    }
    await page.screenshot({ path: path.join(SHOTS, `${base}-${tag}.png`), fullPage: true });
  }
  await page.setViewportSize(DESKTOP);
}
async function step(name, fn) {
  try { await fn(); log(true, name); return true; } catch (e) {
    log(false, name, String(e.message).split('\n')[0]);
    bug(name, `Step failed: ${String(e.message).split('\n')[0]}`);
    try { await page.screenshot({ path: path.join(SHOTS, `FAIL-${name.replace(/\W+/g, '_').slice(0, 40)}.png`), fullPage: true }); } catch {}
    return false;
  }
}
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };
const text = async () => (await page.locator('body').innerText());
const settle = (ms = 300) => page.waitForTimeout(ms);
const go = async (p) => { await page.goto(BASE + p); await page.waitForLoadState('networkidle'); await settle(); };
const btn = (name, opts = {}) => page.getByRole('button', { name, ...opts });
const link = (name, opts = {}) => page.getByRole('link', { name, ...opts });
const field = (label) => page.getByLabel(label, { exact: true });

async function signUp(u, from) {
  if (from) { await go(from); await link('Create an account').click(); } else await go('/sign-up');
  await page.waitForURL('**/sign-up');
  await field('Name').fill(u.name);
  await field('Email').fill(u.email);
  await field('Password').fill(PASSWORD);
  await btn('Create account').click();
  await page.waitForURL('**/verify**');
  await field('Confirmation code').fill('123456');
  await btn('Confirm').click();
  await page.waitForURL('**/sign-in');
}
async function signIn(u) {
  if (!page.url().includes('/sign-in')) await go('/sign-in');
  await field('Email').fill(u.email);
  await field('Password').fill(PASSWORD);
  await btn('Sign in', { exact: true }).click();
  await settle(500);
}
async function signOut() {
  await page.setViewportSize(DESKTOP);
  const b = btn('Sign out');
  if (await b.count() === 0) throw new Error('No Sign out button visible');
  await b.first().click();
  await settle(500);
}
async function signOutIfIn() { if (await btn('Sign out').count()) await signOut(); }
async function loginAs(u) { await signOutIfIn(); await go('/sign-in'); await signIn(u); }
async function groupPath() { return new URL(page.url()).pathname.match(/\/groups\/([^/]+)/)?.[1]; }

let CODE = '', GID = '';
const reveals = {};   // user name -> receiver name
const display = (n) => users.find((u) => u.name === n)?.display;

/* ---------------- 1. landing ---------------- */
await step('landing page loads', async () => {
  await go('/');
  expect((await text()).includes('Secret Santa'), 'headline missing');
  await shot('landing');
});

/* ---------------- 2. organiser sign-up + group ---------------- */
await step('organiser sign-up with verify code 123456', async () => {
  await go('/sign-up'); await shot('sign-up');
  await signUp(org);
  await shot('sign-in');
});
await step('sign-up validation errors shown', async () => {
  await go('/sign-up');
  await btn('Create account').click();
  const t = await text();
  expect(t.includes('Enter your name.') && t.includes('Enter a valid email'), 'validation text missing');
});
await step('organiser sign-in', async () => {
  await signIn(org);
  await page.waitForURL('**/groups');
  await shot('groups-empty');
});
async function wishlistFlow(u, mode) {
  await go(`/groups/${GID}/wishlist`);
  if (mode === 'finder') {
    await field('Search').fill('book');
    await btn('Search').click();
    await page.getByRole('button', { name: /^Add to wishlist: / }).first().waitFor();
    await shot('wishlist-finder-results');
    await page.getByRole('button', { name: /^Add to wishlist: / }).first().click();
    expect(/Added .* to your wishlist/.test(await text()), 'finder confirmation missing');
    // navigate away WITHOUT saving: is the item lost?
    await go(`/groups/${GID}/wishlist`);
    const n = await page.getByRole('heading', { name: /^Item \d/ }).count();
    if (n === 0) bug('wishlist/finder', 'Finder says "Added ... to your wishlist" but the item is only in the unsaved form; leaving the page without "Save wishlist" loses it silently.');
    await field('Search').fill('book');
    await btn('Search').click();
    await page.getByRole('button', { name: /^Add to wishlist: / }).first().click();
  }
  const have = await page.getByRole('heading', { name: /^Item \d/ }).count();
  for (let i = have; i < 3; i++) {
    await btn('Add an item').click();
    await page.getByLabel('Title', { exact: true }).nth(i).fill(`${u.name} gift idea ${i + 1}`);
    if (i === 0) await page.getByLabel(/^Price in/).nth(0).fill('500');
  }
  if (u === org) {
    await btn('Add an item').click();
    await btn('Save wishlist').click();
    expect((await text()).includes('Give this item a title'), 'blank title error missing');
    await btn('Remove item 4').click();
  }
  await btn('Save wishlist').click();
  await page.getByText('Your wishlist is saved.').waitFor();
  if (u === members[0]) await shot('wishlist-saved');
}
await step('organiser creates group (3 steps) and copies invite code from UI', async () => {
  await go('/groups/new');
  await shot('group-new-details');
  await field('Group name').fill('Frost Gang');
  await field('Lowest gift amount').fill('300');
  await field('Highest gift amount').fill('1500');
  await field('Wishlists due by').fill('2026-12-20');
  await field('Draw date').fill('2026-12-24');
  await btn('Continue').click();
  await page.getByText('Step 2 of 3').waitFor();
  await btn('Show invite code and link').click();
  await page.getByText('Invite ready').waitFor();
  await shot('group-new-invites');
  const t = await text();
  console.log('   invite step text:', JSON.stringify(t.slice(t.indexOf('Invite ready'), t.indexOf('Invite ready') + 300)));
  const m = t.match(/Invite code\s+([A-Z0-9]{4,16})\b/);
  expect(m, 'could not find invite code in UI');
  CODE = m[1];
  const linkCode = t.match(/\/join\/([A-Z0-9]+)/)?.[1];
  if (linkCode !== CODE) bug('group-new invites', `Invite link code ${linkCode} differs from displayed code ${CODE}`);
  console.log('   invite code =', CODE);
  const copy = page.getByRole('button', { name: /copy/i });
  if (await copy.count()) { await copy.first().click(); await settle(); } else bug('group-new invites', 'No Copy button for invite code/link');
  await btn('Continue').click();
  await page.getByText('Step 3 of 3').waitFor();
  await shot('group-new-offlimits');
  await btn('Finish').click();
  await page.waitForURL(/\/groups\/[^/]+$/);
  GID = await groupPath();
  await settle(500);
  await shot('group-home-organiser-predraw');
});
await step('organiser adds own details and wishlist (organiser participates)', async () => {
  await btn('Add my details').click();
  await field('Name shown to the group').fill(org.display);
  await field('Delivery address').fill(org.address);
  await btn('Save', { exact: true }).click();
  await page.getByText('Change my details').waitFor();
  await wishlistFlow(org, 'plain');
});
await step('organiser signs out', async () => { await go(`/groups/${GID}`); await signOut(); expect((await text()).includes('Sign in'), 'not signed out'); });

/* ---------------- 3. members join via /join/CODE ---------------- */
async function joinAs(u, idx) {
  await signOutIfIn();
  if (idx === 0) {
    await go(`/join/${CODE}`);
    await shot('join-signed-out');
    await signUp(u, `/join/${CODE}`);
    await signIn(u);
    const url = page.url();
    if (!url.includes('/join/')) bug('join -> sign-up -> sign-in', `Start at /join/${CODE}, choose "Create an account": after sign-up, verify and sign-in the user lands on ${new URL(url).pathname}, not back on /join/${CODE}. The "from" state is dropped by SignUp/Verify, so the invite is forgotten.`);
  } else {
    await signUp(u);
    await signIn(u);
  }
  await go(`/join/${CODE}`);
  if (idx === 0) await shot('join-invite');
  await btn('Join this group').click();
  await page.getByRole('heading', { name: 'Your details' }).waitFor();
  if (idx === 0) await shot('join-details');
  await field('Name shown to the group').fill(u.display);
  await field('Delivery address').fill(u.address);
  await btn('Save and go to the group').click();
  await page.waitForURL(/\/groups\/[^/]+$/);
  await settle(400);
  if (idx === 0) await shot('group-home-member-predraw');
  expect((await text()).includes('Your next steps'), 'next steps missing');
  await wishlistFlow(u, idx === 1 ? 'finder' : 'plain');
  await go(`/groups/${GID}`);
  expect((await text()).includes('Edit my wishlist'), 'wishlist step not marked done');
  await signOut();
}
for (let i = 0; i < members.length; i++) {
  await step(`member ${members[i].name}: sign up, join via /join/CODE, details, wishlist${i === 1 ? ' (with product finder)' : ''}`, () => joinAs(members[i], i));
}
await step('invalid invite code shows friendly error', async () => {
  await go('/join/NOPE123'); expect((await text()).includes('could not find that invite'), 'no friendly error');
  await shot('join-bad-code');
});

/* ---------------- 4. draw ---------------- */
await step('organiser runs the draw', async () => {
  await loginAs(org);
  await go(`/groups/${GID}`);
  const t = await text();
  expect(/4 joined/.test(t), 'expected "4 joined": ' + (t.match(/\d+ joined[^\n]*/)?.[0]));
  await shot('group-home-organiser-dashboard');
  await btn('Run the draw').click();
  await page.getByText('The draw is done').waitFor();
  await shot('group-home-organiser-drawn');
});

async function readReveal(u) {
  await go(`/groups/${GID}/reveal`);
  const h1 = await page.locator('h1').innerText();
  const t = await text();
  const inH1 = users.filter((x) => h1.includes(x.display));
  expect(inH1.length === 1, `reveal H1 shows ${inH1.length} people: ${h1}`);
  expect(inH1[0].name !== u.name, 'user drew themself');
  const others = users.filter((x) => x.name !== u.name && x.name !== inH1[0].name && t.includes(x.display));
  if (others.length) bug('reveal', `${u.name}'s reveal page also mentions other member(s): ${others.map((o) => o.display).join(', ')}`);
  reveals[u.name] = inH1[0].name;
  expect(t.includes(inH1[0].address.split('\n')[0]), 'receiver address missing');
  expect(t.includes(`${inH1[0].name} gift idea`) || /Paperback|Their wishlist/.test(t), 'wishlist missing');
}
for (const u of users) {
  await step(`${u.name} opens reveal and sees exactly one person`, async () => {
    await loginAs(u);
    await readReveal(u);
    if (u === org) await shot('reveal-organiser');
    if (u === members[0]) await shot('reveal-member');
  });
}
await step('reveals form a valid permutation (no self, each receiver once)', async () => {
  const rs = Object.values(reveals);
  expect(rs.length === 4 && new Set(rs).size === 4, `reveals: ${JSON.stringify(reveals)}`);
  console.log('   reveals:', JSON.stringify(reveals));
});

/* ---------------- 5. dropout repair ---------------- */
const dropper = members[2]; // Dax
const before = { ...reveals };
await step(`organiser marks ${dropper.name} out`, async () => {
  await loginAs(org);
  await go(`/groups/${GID}`);
  await btn(`Mark ${dropper.display} out`).click();
  await shot('dropout-confirm');
  await btn(`Yes, mark ${dropper.display} out`).click();
  await page.getByText('Out of the group').waitFor();
  await shot('dropout-done-organiser');
});
const remaining = users.filter((u) => u !== dropper);
const after = {};
for (const u of remaining) {
  await step(`${u.name} after dropout: one valid person, only "assignment updated" if affected`, async () => {
    await loginAs(u);
    await go(`/groups/${GID}`);
    const t = await text();
    const upd = /Your assignment was updated/i.test(t);
    if ((t.includes(dropper.display) || t.includes(dropper.name)) && u !== org) bug('group home after dropout', `${u.name} sees dropped-out member's name on group home`);
    if (upd && u === members[0]) await shot('dropout-notice-member');
    if (/\nUpdates\n/.test(t)) {
      const block = t.split('\nUpdates\n')[1].split(/Your next steps|Organiser dashboard/)[0];
      console.log(`   ${u.name} Updates block:`, JSON.stringify(block.trim()));
      if (users.some((x) => x !== u && block.includes(x.display))) bug('group home after dropout', `${u.name}'s update mentions another member's name: ${block.trim()}`);
    }
    await readReveal(u);
    after[u.name] = reveals[u.name];
    const changed = before[u.name] !== after[u.name];
    console.log(`   ${u.name}: ${before[u.name]} -> ${after[u.name]}, notice=${upd}`);
    expect(after[u.name] !== dropper.name, 'still assigned to dropped-out member');
    if (changed && !upd) bug('dropout repair', `${u.name}'s receiver changed (${before[u.name]} -> ${after[u.name]}) but no "assignment updated" notice`);
    if (!changed && upd) bug('dropout repair', `${u.name} got "assignment updated" but receiver is unchanged`);
  });
}
await step('after dropout: remaining reveals form a permutation of the 3 remaining', async () => {
  const rs = Object.values(after);
  expect(rs.length === 3 && new Set(rs).size === 3 && rs.every((r) => remaining.some((x) => x.name === r)), JSON.stringify(after));
});
await step('dropped-out user view is sensible', async () => {
  await loginAs(dropper);
  await go(`/groups/${GID}`);
  await shot('dropout-view-of-dropped-user');
  const dt = await text();
  console.log('   dropped user home text:', JSON.stringify(dt.slice(0, 300)));
  if (!/no longer|out of|removed|left/i.test(dt)) bug('group home (dropped-out member)', `${dropper.name} was marked out but their group page just shows the normal "Member" chip and no explanation; nothing says they are out of the draw.`);
  await go(`/groups/${GID}/reveal`);
  const r = await text();
  const old = display(before[dropper.name]);
  if (r.includes(old)) bug('reveal (dropped user)', `${dropper.name} can still see the old receiver's details (${old}) on /reveal after being marked out.`);
});

/* ---------------- 6. messages / nudge / gift ---------------- */
// pick a giver whose receiver is not the organiser (the organiser dashboard legitimately lists all member names)
const A = remaining.find((u) => after[u.name] !== org.name) || remaining[1];
const B = users.find((u) => u.name === after[A.name]);
console.log(`   messaging pair: giver ${A.name} -> receiver ${B.name}`);
const MSG1 = 'Hello from your Santa, any favourite colour?';
const REPLY = 'Teal please, thank you!';
await step(`${A.name} (giver) sends anonymous message and a nudge`, async () => {
  await loginAs(A);
  await go(`/groups/${GID}/messages`);
  await shot('messages-empty-giver');
  await field('Your message').fill(MSG1);
  await btn('Send message').click();
  await page.getByText('Sent. Your name is not shown.').waitFor();
  await shot('messages-giver-sent');
  await btn('Nudge about their wishlist').click();
  await page.getByText('Nudge sent.').waitFor();
  await btn('Nudge about their wishlist').click();
  await settle(500);
  if (!/one nudge a day/i.test(await text())) bug('messages/nudge', 'Second nudge within a day showed no rate-limit message.');
});
await step(`${B.name} (receiver) sees message without sender identity, sees nudge notice, replies`, async () => {
  await loginAs(B);
  await go(`/groups/${GID}`);
  const home = await text();
  expect(/gentle nudge/i.test(home), 'nudge notice not on group home');
  expect(!home.includes(A.display) && !home.includes(A.name), 'nudge leaks sender name');
  await shot('nudge-notice-receiver');
  await go(`/groups/${GID}/messages`);
  await page.getByRole('tab', { name: 'From your Secret Santa' }).click();
  await page.getByText(MSG1).waitFor();
  const t = await text();
  expect(!t.includes(A.display) && !t.includes(A.name), 'message leaks sender name');
  expect(/Anonymous/.test(t), 'no "Anonymous" label');
  await shot('messages-receiver-inbox');
  await field('Your reply').fill(REPLY);
  await btn('Send message').click();
  await page.getByText('Sent. Your name is not shown.').waitFor();
});
await step(`${A.name} sees reply without receiver identity`, async () => {
  await loginAs(A);
  await go(`/groups/${GID}/messages`);
  await page.getByText(REPLY).waitFor();
  expect(/Anonymous/.test(await text()), 'reply not labelled Anonymous');
  await shot('messages-giver-with-reply');
});

await step('gift: giver marks purchased with proof screenshot', async () => {
  await go(`/groups/${GID}/gift`);
  await shot('gift-giver-start');
  await page.setInputFiles('#proof', PROOF);
  await page.getByAltText('Preview of your order screenshot').waitFor();
  await field('Expected delivery date (optional)').fill('2026-12-28');
  await btn('Mark as purchased').click();
  await page.getByText('Saved. Your gift is marked as purchased.').waitFor();
  expect((await page.getByTestId('gift-status').innerText()) === 'Purchased', 'status not Purchased');
  await shot('gift-giver-purchased');
});
await step('gift: receiver sees proof and "on its way"', async () => {
  await loginAs(B);
  await go(`/groups/${GID}/gift`);
  const t = await text();
  expect(/Your gift is on its way/.test(t), 'on its way missing');
  expect(await page.getByAltText('Order screenshot shared by your Secret Santa').count() === 1, 'proof image not visible to receiver');
  expect(!t.includes(A.display), 'receiver sees giver name on gift page');
  await shot('gift-receiver-purchased');
});
await step('gift: organiser cannot see proof / giver identity (dashboard)', async () => {
  await loginAs(org);
  await go(`/groups/${GID}`);
  const t = await text();
  expect(!t.includes('Order screenshot'), 'organiser sees order screenshot');
});
await step('gift: cancel with apology, NOT revealing identity', async () => {
  await loginAs(A);
  await go(`/groups/${GID}/gift`);
  await btn('Cancel this order').click();
  await field('Your apology to the receiver').fill('Sorry, the shop ran out of stock.');
  await shot('gift-cancel-form');
  await btn('Cancel order and send message').click();
  await page.getByText(/Your order is cancelled/).waitFor();
  expect((await page.getByTestId('gift-status').innerText()) === 'Cancelled', 'status not Cancelled');
  await shot('gift-giver-cancelled');
  await loginAs(B);
  await go(`/groups/${GID}/gift`);
  const t = await text();
  expect(t.includes('Sorry, the shop ran out of stock.'), 'apology not visible to receiver');
  expect(!t.includes(A.display) && !t.includes(`From ${A.name}`), 'anonymous apology reveals giver name');
  expect(/The order was cancelled/.test(t), 'receiver status text missing');
  await shot('gift-receiver-cancelled-anon');
});
await step('gift: re-purchase then cancel WITH identity reveal', async () => {
  await loginAs(A);
  await go(`/groups/${GID}/gift`);
  await btn('Mark as purchased').click();
  await page.getByText('Saved. Your gift is marked as purchased.').waitFor();
  await btn('Cancel this order').click();
  await field('Your apology to the receiver').fill('Really sorry, courier lost it.');
  await page.getByLabel('Show my name to the receiver in this message').check();
  await btn('Cancel order and send message').click();
  await page.getByText(/Your order is cancelled/).waitFor();
  await loginAs(B);
  await go(`/groups/${GID}/gift`);
  const t = await text();
  expect(t.includes('Really sorry, courier lost it.'), 'second apology missing');
  expect(t.includes(`From ${A.display}`), 'revealed name not shown to receiver');
  await shot('gift-receiver-cancelled-revealed');
  await go(`/groups/${GID}/messages`);
  await page.getByRole('tab', { name: 'From your Secret Santa' }).click();
  if (!(await text()).includes('courier lost it')) note('Revealed apology (form hint says "they can reply to it") is not in the Messages thread, and the gift page has no reply control.');
  await shot('messages-receiver-after-reveal');
});
await step('gift: third purchase, receiver confirms delivery, then thank-you', async () => {
  await loginAs(A);
  await go(`/groups/${GID}/gift`);
  await btn('Mark as purchased').click();
  await page.getByText('Saved. Your gift is marked as purchased.').waitFor();
  await loginAs(B);
  await go(`/groups/${GID}/messages`);
  await page.getByRole('tab', { name: 'From your Secret Santa' }).click();
  expect(await btn('Say thank you').first().isDisabled(), 'thank you should be locked before delivery');
  await go(`/groups/${GID}/gift`);
  await btn('I received it').click();
  await page.getByText(/marked as received/).first().waitFor();
  await shot('gift-receiver-delivered');
  await go(`/groups/${GID}/messages`);
  await page.getByRole('tab', { name: 'From your Secret Santa' }).click();
  await field('Your thank you').fill('Lovely gift, thanks!');
  await btn('Say thank you').click();
  await page.getByText('Thank you sent.').waitFor();
  await shot('messages-thanks-sent');
  await loginAs(A);
  await go(`/groups/${GID}/gift`);
  expect((await page.getByTestId('gift-status').innerText()) === 'Delivered', 'giver status not Delivered');
  await shot('gift-giver-delivered');
  await go(`/groups/${GID}`);
  const ht = await text();
  expect(ht.includes('Lovely gift, thanks!'), 'thank-you not delivered to giver Updates');
  if (A !== org) expect(!ht.includes(B.display), 'thank-you reveals receiver name to giver');
  await shot('group-home-giver-thankyou');
  await go(`/groups/${GID}/messages`);
  if (!(await text()).includes('Lovely gift, thanks!')) note('Thank-you arrives only as an Update on the group home page, not in the Messages thread, so the giver can look for it in the wrong place.');
});

/* ---------------- 7. misc main screens ---------------- */
await step('groups list, about, reset, wrong password, route guard', async () => {
  await go('/groups'); await shot('groups-list');
  await signOut();
  await go('/about'); await shot('about');
  await go('/reset'); await shot('reset');
  await go('/sign-in');
  await field('Email').fill(org.email); await field('Password').fill('wrongpassword');
  await btn('Sign in', { exact: true }).click(); await settle();
  expect((await text()).includes('incorrect'), 'wrong-password error missing');
  await shot('sign-in-error');
  await go('/groups'); await settle(500);
  expect(page.url().includes('/sign-in'), 'protected route did not redirect to sign-in; at ' + page.url());
});

const uniqueErrors = [...new Set(consoleErrors)];
console.log('\nConsole errors/warnings:', uniqueErrors.length ? '' : 'none');
uniqueErrors.forEach((e) => console.log('  ', e));
const pass = results.filter((r) => r.ok).length;
console.log(`\n${pass}/${results.length} steps passed, ${bugs.filter((b) => b.where !== 'note').length} issues recorded`);
fs.writeFileSync(path.join(HERE, 'last-run.json'), JSON.stringify({ results, bugs, consoleErrors: uniqueErrors }, null, 2));
await browser.close();
process.exit(results.every((r) => r.ok) ? 0 : 1);
