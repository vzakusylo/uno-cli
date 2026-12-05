/**
 * Are the twelve codenames actually free on the site?
 *
 * A name can be taken by somebody else's account, in which case Continue stays
 * put or the page asks for a password. One browser, one name after another, so
 * this costs seconds rather than a dozen launches.
 *
 *   node tools/check-names.mjs                 # the twelve strategy names
 *   node tools/check-names.mjs ana bob carl     # or any list
 */

import { chromium } from 'playwright';
import { STRATEGY_NAMES } from '../strategies.js';

const BASE = 'https://www.uno-special-edition.com';
const names = process.argv.slice(2).length ? process.argv.slice(2) : STRATEGY_NAMES;

const ctx = await chromium.launchPersistentContext(
  new URL('../.profiles/_namecheck', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'),
  { headless: true, viewport: { width: 1200, height: 860 } },
);
const page = ctx.pages()[0] || (await ctx.newPage());

const results = [];
for (const name of names) {
  let verdict = 'unknown';
  try {
    // Start from a clean session each time, or we stay logged in as the last one.
    await ctx.clearCookies();
    await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
    const box = page.getByPlaceholder('Your username');
    await box.waitFor({ timeout: 15000 });
    await box.fill(name);

    const pwd = page.locator('input[type="password"]');
    const wantsPassword = (await pwd.count()) > 0 && await pwd.first().isVisible().catch(() => false);

    const go = page.getByRole('button', { name: /continue/i }).first();
    if (await go.isDisabled().catch(() => false)) {
      verdict = 'rejected (button stays disabled — name not allowed)';
    } else {
      await go.click();
      try {
        await page.waitForURL((u) => !u.pathname.includes('/login'), { timeout: 12000 });
        verdict = 'free';
        // Don't leave a live session behind holding the name.
        await ctx.clearCookies();
      } catch {
        const msg = await page.locator('.invalid-feedback, .alert, [class*="error"]')
          .first().innerText().catch(() => '');
        verdict = `taken or blocked${msg ? ': ' + msg.replace(/\s+/g, ' ').trim().slice(0, 80) : ''}`
          + (wantsPassword ? ' (password field present)' : '');
      }
    }
  } catch (e) {
    verdict = 'error: ' + e.message.split('\n')[0].slice(0, 70);
  }
  results.push({ name, verdict });
  console.log(`${name.padEnd(12)} ${verdict}`);
}

await ctx.close();
const free = results.filter((r) => r.verdict === 'free').map((r) => r.name);
console.log(`\n${free.length}/${results.length} free: ${free.join(' ') || '(none)'}`);
