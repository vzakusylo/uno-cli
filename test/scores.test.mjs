import test from 'node:test';
import assert from 'node:assert/strict';
import { appendFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { record, readAll, tally } from '../scores.js';

test('score records round-trip and malformed lines do not hide later records', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'uno-scores-'));
  t.after(() => rm(dir, { recursive: true }));
  const file = join(dir, 'scores.jsonl');
  const entry = { bot: 'echo', won: true, rounds: 12 };
  const first = await record(entry, file);
  assert.deepEqual(await readAll(file), [{ ...entry, at: first.at }]);
  assert.equal(new Date(first.at).toISOString(), first.at);
  await appendFile(file, '{"interrupted":\n');
  const second = await record({ bot: 'sunshine', won: false }, file);
  assert.deepEqual(await readAll(file), [first, second]);
});

test('tally sorts by win rate, then by games played', () => {
  const rows = [
    { bot: 'half', won: false },
    { bot: 'half', won: true },
    { bot: 'one', won: true },
    { bot: 'two', won: true },
    { bot: 'two', won: true },
  ];
  const { table, matches } = tally(rows);
  assert.equal(matches, 5);
  assert.deepEqual(table.map(({ bot, played, won, lost, winRate }) =>
    [bot, played, won, lost, winRate]), [
    ['two', 2, 2, 0, 1],
    ['one', 1, 1, 0, 1],
    ['half', 2, 1, 1, 0.5],
  ]);
});
