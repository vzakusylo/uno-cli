/**
 * Builds the private scoreboard page from logs/scores.jsonl.
 *
 *   node tools/build-score-page.mjs            # -> reports/scoreboard.html
 *   node tools/build-score-page.mjs --pass foo # a different sign-in word
 *
 * About the sign-in: the page asks for a word and checks its SHA-256 against
 * a hash baked in at build time. That hides the contents from someone glancing
 * over your shoulder — nothing more. The page is a static file, so anyone who
 * can open it can read its source, data included. The real protection is that
 * the artifact is private to your account unless you share it.
 */

import { writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { readAll, tally } from '../scores.js';
import { STRATEGIES } from '../strategies.js';

const args = process.argv.slice(2);
const passAt = args.indexOf('--pass');
const PASS = passAt >= 0 ? args[passAt + 1] : 'antonio';

const rows = await readAll();
const { table, matches } = tally(rows);

// Chat, newest match first, with the bot that said each line.
const chatter = rows
  .filter((r) => Array.isArray(r.chat) && r.chat.length)
  .slice(-40)
  .reverse()
  .map((r) => ({
    bot: r.bot,
    at: r.at,
    strategy: r.label,
    result: r.won === true ? 'won' : r.won === false ? 'lost' : 'unclear',
    lines: r.chat.map((c) => c.text),
  }));

const roster = Object.entries(STRATEGIES).map(([name, s]) => ({
  name, label: s.label, hint: s.hint,
}));

const data = {
  built: new Date().toISOString(),
  matches,
  table,
  chatter,
  roster,
};

const hash = createHash('sha256').update(PASS, 'utf8').digest('hex');

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Bot Scoreboard</title>
<style>
  :root {
    color-scheme: light dark;
    --bg: #f6f7f9;
    --panel: #ffffff;
    --line: #e2e5ea;
    --ink: #16181d;
    --soft: #5d646f;
    --accent: #b4441f;
    --win: #1f7a4d;
    --loss: #a3341f;
    --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  }
  @media (prefers-color-scheme: dark) {
    :root:not([data-theme="light"]) {
      --bg: #11131a; --panel: #181b23; --line: #272c37;
      --ink: #e9ebf0; --soft: #9aa3b2; --accent: #ff8a5c;
      --win: #4cc38a; --loss: #f0785a;
    }
  }
  :root[data-theme="dark"] {
    --bg: #11131a; --panel: #181b23; --line: #272c37;
    --ink: #e9ebf0; --soft: #9aa3b2; --accent: #ff8a5c;
    --win: #4cc38a; --loss: #f0785a;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0; background: var(--bg); color: var(--ink);
    font: 16px/1.55 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .wrap { max-width: 880px; margin: 0 auto; padding: 48px 16px 72px; }
  h1 { font-size: 1.55rem; margin: 0 0 4px; letter-spacing: -.02em; }
  .sub { color: var(--soft); font-size: .9rem; margin: 0 0 32px; }
  .panel {
    background: var(--panel); border: 1px solid var(--line);
    border-radius: 12px; padding: 20px; margin: 0 0 20px;
  }
  /* sign-in */
  #gate { max-width: 400px; margin: 12vh auto; }
  #gate h1 { font-size: 1.25rem; }
  label { display: block; font-size: .82rem; color: var(--soft); margin: 0 0 6px; }
  input {
    width: 100%; padding: 11px 12px; font: inherit; color: var(--ink);
    background: var(--bg); border: 1px solid var(--line); border-radius: 8px;
  }
  input:focus { outline: 2px solid var(--accent); outline-offset: 1px; }
  button {
    margin-top: 12px; width: 100%; padding: 11px 14px; font: inherit; font-weight: 600;
    color: #fff; background: var(--accent); border: 0; border-radius: 8px; cursor: pointer;
  }
  button:hover { filter: brightness(1.08); }
  .err { color: var(--loss); font-size: .85rem; min-height: 1.3em; margin-top: 10px; }
  /* stats */
  .tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 12px; margin-bottom: 20px; }
  .tile { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 14px 16px; }
  .tile b { display: block; font-size: 1.6rem; font-variant-numeric: tabular-nums; letter-spacing: -.02em; }
  .tile span { color: var(--soft); font-size: .78rem; text-transform: uppercase; letter-spacing: .06em; }
  table { width: 100%; border-collapse: collapse; font-size: .92rem; }
  th { text-align: left; font-size: .74rem; text-transform: uppercase; letter-spacing: .06em;
       color: var(--soft); font-weight: 600; padding: 0 10px 8px 0; border-bottom: 1px solid var(--line); }
  td { padding: 9px 10px 9px 0; border-bottom: 1px solid var(--line); vertical-align: top; }
  tr:last-child td { border-bottom: 0; }
  .name { font-family: var(--mono); font-weight: 600; }
  .label { color: var(--soft); font-size: .84rem; }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  .bar { height: 5px; border-radius: 3px; background: var(--line); overflow: hidden; min-width: 54px; }
  .bar i { display: block; height: 100%; background: var(--win); }
  h2 { font-size: 1rem; margin: 28px 0 12px; letter-spacing: -.01em; }
  .talk { border-left: 2px solid var(--line); padding: 2px 0 2px 14px; margin: 0 0 18px; }
  .talk .who { font-family: var(--mono); font-size: .82rem; color: var(--accent); }
  .talk .when { color: var(--soft); font-size: .76rem; }
  .talk p { margin: 5px 0; }
  .tag { display: inline-block; font-size: .7rem; padding: 1px 7px; border-radius: 99px;
         border: 1px solid var(--line); color: var(--soft); vertical-align: 1px; }
  .won { color: var(--win); border-color: currentColor; }
  .lost { color: var(--loss); border-color: currentColor; }
  .empty { color: var(--soft); font-size: .9rem; }
  footer { color: var(--soft); font-size: .78rem; margin-top: 36px; border-top: 1px solid var(--line); padding-top: 14px; }
  code { font-family: var(--mono); font-size: .85em; }
</style>
</head>
<body>

<div id="gate" class="wrap">
  <div class="panel">
    <h1>Bot scoreboard</h1>
    <p class="sub">Private. Sign in to read the scores and the table chat.</p>
    <form id="f">
      <label for="p">Password</label>
      <input id="p" type="password" autocomplete="current-password" autofocus>
      <button type="submit">Sign in</button>
      <div class="err" id="e"></div>
    </form>
  </div>
</div>

<main id="app" class="wrap" hidden></main>

<script>
const DATA = ${JSON.stringify(data)};
const HASH = "${hash}";

const fmt = (iso) => { try { return new Date(iso).toLocaleString(); } catch { return iso || ''; } };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;' }[c]));

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

document.getElementById('f').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const err = document.getElementById('e');
  try {
    const got = await sha256(document.getElementById('p').value);
    if (got !== HASH) { err.textContent = 'Not that one.'; return; }
  } catch { err.textContent = 'This browser cannot check the password.'; return; }
  document.getElementById('gate').hidden = true;
  const app = document.getElementById('app');
  app.hidden = false;
  render(app);
});

function render(app) {
  const t = DATA.table;
  const played = t.reduce((n, b) => n + b.played, 0);
  const wins = t.reduce((n, b) => n + b.won, 0);
  const lines = DATA.chatter.reduce((n, c) => n + c.lines.length, 0);

  app.innerHTML = \`
    <h1>Bot scoreboard</h1>
    <p class="sub">Twelve strategies playing UNO against each other · built \${fmt(DATA.built)}</p>

    <div class="tiles">
      <div class="tile"><b>\${DATA.matches}</b><span>matches logged</span></div>
      <div class="tile"><b>\${t.length}</b><span>bots seen</span></div>
      <div class="tile"><b>\${wins}</b><span>wins recorded</span></div>
      <div class="tile"><b>\${lines}</b><span>chat lines</span></div>
    </div>

    <div class="panel">
      \${t.length ? \`<table>
        <thead><tr>
          <th>Bot</th><th>Strategy</th><th class="num">Played</th>
          <th class="num">Won</th><th class="num">Rate</th><th></th>
        </tr></thead>
        <tbody>\${t.map((b) => \`<tr>
          <td class="name">\${esc(b.bot)}</td>
          <td class="label">\${esc(b.label || '—')}</td>
          <td class="num">\${b.played}</td>
          <td class="num">\${b.won}</td>
          <td class="num">\${Math.round(b.winRate * 100)}%</td>
          <td><div class="bar"><i style="width:\${Math.round(b.winRate * 100)}%"></i></div></td>
        </tr>\`).join('')}</tbody>
      </table>\` : '<p class="empty">No finished matches recorded yet. Run a bot with a strategy and rebuild this page.</p>'}
    </div>

    <h2>Table chat</h2>
    \${DATA.chatter.length ? DATA.chatter.map((c) => \`
      <div class="talk">
        <div><span class="who">\${esc(c.bot)}</span>
          <span class="tag \${c.result === 'won' ? 'won' : c.result === 'lost' ? 'lost' : ''}">\${esc(c.result)}</span>
          <span class="when">· \${fmt(c.at)}\${c.strategy ? ' · ' + esc(c.strategy) : ''}</span></div>
        \${c.lines.map((l) => \`<p>\${esc(l)}</p>\`).join('')}
      </div>\`).join('')
      : '<p class="empty">Nothing said yet — bots talk only when started with <code>--chat</code>.</p>'}

    <h2>Who is who</h2>
    <div class="panel"><table>
      <thead><tr><th>Codename</th><th>Strategy</th><th>The tell</th></tr></thead>
      <tbody>\${DATA.roster.map((r) => \`<tr>
        <td class="name">\${esc(r.name)}</td>
        <td>\${esc(r.label)}</td>
        <td class="label">\${esc(r.hint)}</td>
      </tr>\`).join('')}</tbody>
    </table></div>

    <footer>
      The password only hides this at a glance — the page is a static file, so
      anyone who can open the link can read its source and the data in it. What
      keeps it private is that the artifact is not shared.
    </footer>\`;
}
</script>
</body>
</html>
`;

const out = new URL('../reports/scoreboard.html', import.meta.url).pathname
  .replace(/^\/([A-Za-z]:)/, '$1');
await mkdir(new URL('../reports/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), { recursive: true });
await writeFile(out, html, 'utf8');
console.log(`wrote ${out}`);
console.log(`matches: ${matches} · bots: ${table.length} · chat blocks: ${chatter.length}`);
console.log(`sign-in word: ${PASS} (sha256 ${hash.slice(0, 12)}…)`);
