/**
 * Match results, one JSON object per line in logs/scores.jsonl.
 *
 * Append-only and crash-tolerant: a bot that dies mid-write loses at most its
 * own last line, and every other bot keeps writing. Eight or twelve processes
 * append to the same file, so each record is written in a single `appendFile`
 * call — short lines land atomically enough for this, and the reader skips any
 * line it cannot parse.
 */

import { appendFile, readFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

export const SCORES = new URL('./logs/scores.jsonl', import.meta.url).pathname
  .replace(/^\/([A-Za-z]:)/, '$1');   // /C:/… -> C:/… on Windows

export async function record(entry, file = SCORES) {
  const row = {
    at: new Date().toISOString(),
    ...entry,
  };
  try {
    await mkdir(dirname(file), { recursive: true });
    await appendFile(file, JSON.stringify(row) + '\n', 'utf8');
  } catch { /* never let bookkeeping kill a bot */ }
  return row;
}

export async function readAll(file = SCORES) {
  let text = '';
  try { text = await readFile(file, 'utf8'); } catch { return []; }
  return text.split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => { try { return JSON.parse(l); } catch { return null; } })
    .filter(Boolean);
}

/** Win/loss table per bot, plus per-strategy totals. */
export function tally(rows) {
  const bots = new Map();
  for (const r of rows) {
    if (!r.bot) continue;
    const b = bots.get(r.bot) || {
      bot: r.bot, strategy: r.strategy || null, label: r.label || null,
      played: 0, won: 0, lost: 0, rounds: 0, chatLines: 0, last: null,
    };
    b.played += 1;
    if (r.won === true) b.won += 1;
    else if (r.won === false) b.lost += 1;
    b.rounds += Number(r.rounds) || 0;
    b.chatLines += Number(r.chatLines) || 0;
    b.last = r.at || b.last;
    bots.set(r.bot, b);
  }
  const table = [...bots.values()].map((b) => ({
    ...b,
    winRate: b.played ? b.won / b.played : 0,
  })).sort((a, b) => b.winRate - a.winRate || b.played - a.played);
  return { table, matches: rows.length };
}
