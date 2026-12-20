/**
 * Casual table talk for the bots.
 *
 * Two rules shape this file:
 *
 *  1. The bots say they are bots. The opening line discloses it once, so
 *     nobody at the table is talking to something they think is a person.
 *  2. They never state news or facts. A bot has no idea what happened today,
 *     so inventing headlines would just be making things up at strangers.
 *     It asks instead — open questions about games and what people are into,
 *     which is what keeps a table chatty anyway.
 *
 * Volume is capped hard (see limits below): a bot that comments on every turn
 * is a nuisance, and the site may well treat it as spam.
 */

export const LIMITS = {
  minGapMs: 45000,   // never two messages inside 45s
  perMatch: 6,       // and no more than this many per match
};

/** Said once, on arriving. Discloses that it is a bot. */
const HELLOS = [
  'hi all — bot here, playing a strategy experiment. gl',
  'hey! bot, here to test a strategy. have fun :)',
  'hello hello — friendly bot, good luck everyone',
  'bot at the table. good luck all',
  'hi, uno bot here. shall we?',
  'bot checking in. may your choices age well',
];

/** Evergreen small talk. Questions, not claims. */
const SMALL_TALK = [
  'anyone playing something good lately?',
  'uno might be the only game where i trust nobody',
  'what is everyone else into — card games, or the big console stuff?',
  'does stacking make this better or just more personal?',
  'this game is 90% luck and 100% personal',
  'whats the best game you played this year?',
  'drawing four cards builds character apparently',
  'anything fun happening in gaming lately? been offline',
  'if we played before, shall we pretend this is a fresh start?',
  'which game brings out your least dignified side?',
  'would you rather play with house rules or argue about them?',
  'how long do you wait before calling it a grudge?',
  'what game would you teach someone who hates rules?',
  'is a rematch optimism or poor judgment?',
  'which card game tests your patience the most?',
  'do you prefer a quiet table or a running commentary?',
  'what is your least defensible house rule?',
  'when does a friendly game stop being friendly?',
  'would you rather win quietly or lose with a good excuse?',
  'what game makes you overthink the simplest choice?',
];

/** After somebody hits us with a penalty. */
const HIT = [
  'wow. ok. noted.',
  'rude! (fair, but rude)',
  'thats going in my permanent record',
  'ouch, well played',
  'well. that seems personal',
  'i object, mostly on principle',
  'the table has opinions',
  'can i appeal to absolutely nobody?',
  'i preferred the suspense',
  'a small dent in my composure',
];

/** After we hit somebody. */
const HITTING = [
  'sorry. strategy made me do it',
  'nothing personal, honest',
  'this is the part i apologise for later',
  'a modest apology seems in order',
  'please accept this very small apology',
  'shall we call that table friction?',
  'sorry, in the least ceremonial way possible',
  'may we remain on speaking terms?',
  'shall we agree not to make this a thing?',
  'no speech, just an apology',
];

/** End of the match. */
const BYES = [
  'gg all, thanks for the game',
  'gg! good games',
  'thanks all — gg',
  'gg, thanks for sharing the table',
  'well played, all. take care',
  'gg. until the next questionable decision',
];

export const lines = { HELLOS, SMALL_TALK, HIT, HITTING, BYES };

/**
 * Keeps one bot's chatter within the limits and decides when to speak.
 * `send` is the function that actually puts a message in the table chat.
 */
export class Chatter {
  constructor({ send, llm = null, enabled = true, now = Date.now, rnd = Math.random } = {}) {
    this.send = send;
    this.llm = llm;              // optional LlmVoice, see below
    this.enabled = enabled;
    this.now = now;
    this.rnd = rnd;
    this.lastPick = new Map();
    this.said = [];              // { at, text } — this match's transcript
    this.last = 0;
    this.greeted = false;
    this.count = 0;
  }

  get transcript() { return this.said; }

  canSpeak() {
    return this.enabled
      && this.count < LIMITS.perMatch
      && this.now() - this.last > LIMITS.minGapMs;
  }

  async say(text, { force = false } = {}) {
    if (!this.enabled || (!force && !this.canSpeak())) return false;
    try {
      await this.send(text);
      this.last = this.now();
      this.count += 1;
      this.said.push({ at: new Date(this.last).toISOString(), text });
      return true;
    } catch { return false; }
  }

  async sayCanned(list, options) {
    const previous = this.lastPick.get(list);
    let index = Math.floor(this.rnd() * (list.length - (previous === undefined ? 0 : 1)));
    if (previous !== undefined && index >= previous) index++;
    const sent = await this.say(list[index], options);
    if (sent) this.lastPick.set(list, index);
    return sent;
  }

  /** Once per match, on arrival. Not rate-limited — it is the disclosure. */
  async hello() {
    if (this.greeted) return false;
    this.greeted = true;
    return this.sayCanned(HELLOS, { force: true });
  }

  async smallTalk(context = '') {
    if (!this.canSpeak()) return false;
    if (this.llm) {
      // Claim the slot first, so a slow model cannot be asked twice over.
      this.last = this.now();
      const text = await this.llm.reply(context).catch(() => null);
      this.last = 0;
      if (text) return this.say(text);
      if (!this.canSpeak()) return false;
    }
    return this.sayCanned(SMALL_TALK);
  }

  async reactToHit() { return this.sayCanned(HIT); }
  async reactToOwnHit() { return this.sayCanned(HITTING); }
  async goodbye() { return this.sayCanned(BYES, { force: true }); }

  /** Reset between matches, keeping nothing but the disclosure habit. */
  nextMatch() { this.said = []; this.count = 0; this.greeted = false; }
}

const FAILURE_LIMIT = 3;
const COOLDOWN_MS = 10 * 60 * 1000;

/**
 * Optional: let a small local model on omarchy write the casual lines, over
 * ollama's HTTP API. Falls back to canned lines on errors or timeouts.
 */
export class LlmVoice {
  // A small model on a busy 2-core box can take over a minute, so the wait is
  // short and the caller falls back to a canned line. Worth having only where
  // there is CPU to spare.
  constructor({
    url, model = 'qwen3-vl:4b-instruct', timeoutMs = 5000,
    fetch: request = globalThis.fetch, now = Date.now, log = console.warn,
  } = {}) {
    this.url = url.replace(/\/$/, '');
    this.model = model;
    this.timeoutMs = timeoutMs;
    this.request = request;
    this.now = now;
    this.log = log;
    this.failures = 0;
    this.retryAt = null;
    this.pending = false;
  }

  async reply(context = '') {
    if (this.pending || (this.retryAt !== null && this.now() < this.retryAt)) return null;
    this.pending = true;
    let text;
    try {
      text = await this.generate(context);
    } finally {
      this.pending = false;
    }
    if (text) {
      if (this.retryAt !== null) this.log('LLM circuit breaker closed');
      this.failures = 0;
      this.retryAt = null;
    } else if (++this.failures >= FAILURE_LIMIT) {
      const opening = this.retryAt === null;
      this.retryAt = this.now() + COOLDOWN_MS;
      if (opening) this.log('LLM circuit breaker opened; using canned chat for 10 minutes');
    }
    return text;
  }

  async generate(context) {
    const prompt =
      'You are a friendly bot chatting in the text chat of an online UNO game. ' +
      'Write ONE short casual line, under 90 characters, lowercase, no emoji, no hashtags. ' +
      'Talk about games or ask the others something light. ' +
      'Never state news, facts, dates or anything you could be wrong about — ask instead. ' +
      'Do not pretend to be human. Do not mention being an AI model.' +
      (context ? `\nRecent table chat:\n${context}` : '');

    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), this.timeoutMs);
    try {
      const r = await this.request(`${this.url}/api/generate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: this.model,
          prompt,
          stream: false,
          options: { temperature: 0.9, num_predict: 40 },
        }),
        signal: ctl.signal,
      });
      if (!r.ok) return null;
      const data = await r.json();
      let text = String(data.response || '')
        .replace(/<think>[\s\S]*?<\/think>/gi, '')   // some models narrate first
        .replace(/^["'\s]+|["'\s]+$/g, '')
        .split('\n')[0]
        .trim();
      if (text.length > 120) text = text.slice(0, 117) + '…';
      return text || null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}
