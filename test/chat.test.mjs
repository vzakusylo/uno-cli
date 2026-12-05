import test from 'node:test';
import assert from 'node:assert/strict';
import { Chatter, LlmVoice, LIMITS, lines } from '../chat.js';

test('canned banks have enough short, lowercase lines without emoji or fact cues', () => {
  const minimums = { SMALL_TALK: 20, HIT: 10, HITTING: 10, BYES: 6, HELLOS: 6 };
  for (const [name, minimum] of Object.entries(minimums)) {
    assert.ok(lines[name].length >= minimum, name);
    assert.equal(new Set(lines[name]).size, lines[name].length, name);
    for (const line of lines[name]) {
      assert.ok(Array.from(line).length <= 90, line);
      assert.equal(line, line.toLowerCase(), line);
      assert.doesNotMatch(line, /[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u);
      assert.doesNotMatch(line, /\b(?:\d{4}|today|yesterday|news|latest)\b/i);
      if (name === 'HELLOS') assert.match(line, /\bbot\b/);
    }
  }
});

test('canned picks avoid repeating the last sent line in each bank per bot', async () => {
  const gap = LIMITS.minGapMs + 1;
  let now = gap;
  const sent = [];
  const options = { rnd: () => 0, now: () => now, send: (line) => sent.push(line) };
  const chat = new Chatter(options);
  assert.equal(await chat.reactToOwnHit(), true);
  assert.equal(await chat.reactToOwnHit(), false);
  now += gap;
  assert.equal(await chat.reactToHit(), true);
  now += gap;
  assert.equal(await chat.reactToOwnHit(), true);
  assert.equal(await new Chatter(options).reactToOwnHit(), true);
  assert.deepEqual(sent, [lines.HITTING[0], lines.HIT[0], lines.HITTING[1], lines.HITTING[0]]);
});

test('Chatter enforces the gap and match cap, and resets for a new match', async () => {
  let now = LIMITS.minGapMs + 1;
  const sent = [];
  const chat = new Chatter({ send: (text) => sent.push(text), now: () => now });
  assert.equal(await chat.say('first'), true);
  now += LIMITS.minGapMs;
  assert.equal(await chat.say('too soon'), false);
  now++;
  for (let i = 1; i < LIMITS.perMatch; i++) {
    assert.equal(await chat.say(`line ${i}`), true);
    now += LIMITS.minGapMs + 1;
  }
  assert.equal(await chat.say('over cap'), false);
  assert.equal(sent.length, LIMITS.perMatch);
  chat.nextMatch();
  assert.deepEqual(chat.transcript, []);
  assert.equal(await chat.say('new match'), true);
});

test('hello bypasses the limits once per match', async () => {
  let now = LIMITS.minGapMs + 1;
  const sent = [];
  const chat = new Chatter({ send: (text) => sent.push(text), now: () => now });
  for (let i = 0; i < LIMITS.perMatch; i++) {
    assert.equal(await chat.say('line'), true);
    if (i < LIMITS.perMatch - 1) now += LIMITS.minGapMs + 1;
  }
  assert.equal(await chat.hello(), true);
  assert.equal(await chat.hello(), false);
  chat.nextMatch();
  assert.equal(await chat.hello(), true);
  assert.equal(await chat.hello(), false);
  assert.equal(sent.filter((text) => lines.HELLOS.includes(text)).length, 2);
});

test('a throwing send neither escapes nor consumes a slot', async () => {
  const chat = new Chatter({
    send: () => { throw new Error('send failed'); },
    now: () => LIMITS.minGapMs + 1,
  });
  assert.equal(await chat.say('failed'), false);
  assert.deepEqual(chat.transcript, []);
  assert.equal(chat.canSpeak(), true);
});

const cooldown = 10 * 60 * 1000;
const response = (text) => ({ ok: true, json: async () => ({ response: text }) });

test('breaker counts consecutive failures and uses canned chat until a successful probe', async () => {
  let now = cooldown;
  let calls = 0;
  const logs = [];
  const sent = [];
  const outcomes = [
    () => ({ ok: false }),
    () => response('works'),
    () => { throw new Error('offline'); },
    () => response('<think>no usable text</think>'),
    () => ({ ok: false }),
    () => ({ ok: false }),
    () => response('recovered'),
    () => ({ ok: false }),
    () => response('still available'),
  ];
  const llm = new LlmVoice({
    url: 'http://unused', now: () => now, log: (line) => logs.push(line),
    fetch: async () => outcomes[calls++](),
  });
  assert.equal(await llm.reply(), null);
  assert.equal(await llm.reply(), 'works');
  assert.equal(await llm.reply(), null);
  assert.equal(await llm.reply(), null);
  assert.deepEqual(logs, []);
  assert.equal(await llm.reply(), null);
  assert.equal(logs.length, 1);
  assert.match(logs[0], /opened/);

  now += cooldown - 1;
  const chat = new Chatter({ llm, now: () => now, send: (line) => sent.push(line) });
  assert.equal(await chat.smallTalk(), true);
  assert.ok(lines.SMALL_TALK.includes(sent[0]));
  assert.equal(calls, 5);
  now++;
  assert.equal(await llm.reply(), null);
  assert.equal(await llm.reply(), null);
  assert.equal(calls, 6);
  assert.equal(logs.length, 1);
  now += cooldown;
  assert.equal(await llm.reply(), 'recovered');
  assert.equal(logs.length, 2);
  assert.match(logs[1], /closed/);
  assert.equal(await llm.reply(), null);
  assert.equal(await llm.reply(), 'still available');
  assert.equal(logs.length, 2);
});

test('aborted requests count toward opening the breaker', async () => {
  let calls = 0;
  const logs = [];
  const llm = new LlmVoice({
    url: 'http://unused', timeoutMs: 1, now: () => 0, log: (line) => logs.push(line),
    fetch: (_, { signal }) => new Promise((resolve, reject) => {
      calls++;
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    }),
  });
  for (let i = 0; i < 4; i++) assert.equal(await llm.reply(), null);
  assert.equal(calls, 3);
  assert.equal(logs.length, 1);
  assert.match(logs[0], /opened/);
});
