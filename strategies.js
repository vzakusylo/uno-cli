/**
 * Twelve bot strategies, lifted from Axelrod's prisoner's-dilemma tournaments
 * and mapped onto UNO.
 *
 * The mapping:
 *   defect    = play an attack card — +2, +4, skip, reverse (reverse is a skip
 *               at a two-player table) — which costs the next player cards or
 *               their turn.
 *   cooperate = play a plain number card or a bare wild, or draw.
 *
 * So "the opponent defected" means somebody else played an attack card. Each
 * strategy sees only that one bit of history, as in the original tournaments.
 *
 * Usernames are codenames: the site caps names at ten letters or digits, and
 * nothing in the name says outright which strategy it is. The `label` field
 * is for our logs and never goes in chat.
 */

/** Cards that hurt the next player. */
const ATTACK = /(draw\s*(two|four|2|4)|\+\s*[24]|skip|reverse|block)/i;
/** A wild that only changes colour is not an attack. */
const WILD_PLAIN = /(change\s*color|colour\s*change|^wild$)/i;

export const isAttack = (name = '') => ATTACK.test(name) && !WILD_PLAIN.test(name);

/**
 * Did anybody but us just play an attack card?
 * Reads the activity log bottom-up, newest first, and stops at our own move —
 * we only care what happened since our last turn.
 */
export function readOpponent(activity = [], me = '') {
  const mine = new RegExp(`^\\s*${me}\\b`, 'i');
  let aggressive = false, sawTheirs = false;
  for (let i = activity.length - 1; i >= 0; i--) {
    const line = activity[i];
    if (mine.test(line)) break;            // back to our own move
    sawTheirs = true;
    if (isAttack(line)) { aggressive = true; break; }
  }
  return { aggressive, sawTheirs };
}

/**
 * Each strategy is `posture(h)` returning 'attack' or 'mild', where h is the
 * history this bot keeps: round number, whether the opponent attacked on the
 * previous exchange and the one before, whether they ever have, how long they
 * have been quiet, and a random source.
 */
export const STRATEGIES = {
  /* 1 — Tit for Two Tats: slow to anger, needs two hits in a row. */
  twicebit: {
    label: 'Tit for Two Tats',
    hint: 'bitten twice before it bites back',
    posture: (h) => (h.lastTwo[0] && h.lastTwo[1] ? 'attack' : 'mild'),
  },

  /* 2 — Random: a coin flip, every single turn. */
  coinflip: {
    label: 'Random',
    hint: 'the name is the whole strategy',
    posture: (h) => (h.rnd() < 0.5 ? 'attack' : 'mild'),
  },

  /* 3 — Friedman: one betrayal and it never cooperates again. */
  elephant: {
    label: 'Friedman (grim trigger)',
    hint: 'an elephant never forgets',
    posture: (h) => (h.everAggressive ? 'attack' : 'mild'),
  },

  /* 4 — Joss: Tit for Tat that sneaks in an attack about 10% of the time. */
  slyecho: {
    label: 'Joss',
    hint: 'a mirror with a sly streak',
    posture: (h) => (h.lastTwo[0] || h.rnd() < 0.1 ? 'attack' : 'mild'),
  },

  /* 5 — Graaskamp: Tit for Tat, but probes once on round 50. */
  roundfifty: {
    label: 'Graaskamp',
    hint: 'the number in the name is the round it turns on you',
    posture: (h) => (h.round === 50 || h.lastTwo[0] ? 'attack' : 'mild'),
  },

  /* 6 — Name Withheld: the elaborate one. Mirrors, probes a long quiet spell,
   * and presses harder when it is behind on cards. */
  withheld: {
    label: 'Name Withheld',
    hint: 'seventy-seven lines of nobody-knows-what',
    posture: (h) => {
      if (h.lastTwo[0]) return 'attack';
      if (h.quietRounds >= 5 && h.rnd() < 0.5) return 'attack';  // probe
      if (h.myCards > h.fewestOther + 3) return 'attack';        // losing: push
      return 'mild';
    },
  },

  /* 7 — Tit for Tat: the champion. Mirrors the last move, nothing more.
   * (Codenamed echoback because plain "echo" is taken on the site.) */
  echoback: {
    label: 'Tit for Tat',
    hint: 'it only ever gives back what it got',
    posture: (h) => (h.lastTwo[0] ? 'attack' : 'mild'),
  },

  /* 8 — Tester: opens with an attack. If punished it behaves like Tit for Tat;
   * if it gets away with it, it attacks every other turn. */
  firstpoke: {
    label: 'Tester',
    hint: 'it opens with a poke to see what you do',
    posture: (h) => {
      if (h.round === 1) return 'attack';
      if (h.everAggressive) return h.lastTwo[0] ? 'attack' : 'mild';  // apologise, then mirror
      return h.round % 2 === 0 ? 'attack' : 'mild';                   // unpunished: exploit
    },
  },

  /* 9 — Always Cooperate: never attacks, whatever happens. */
  sunshine: {
    label: 'Always Cooperate',
    hint: 'relentlessly pleasant',
    posture: () => 'mild',
  },

  /* 10 — Always Defect: every attack card, every turn. */
  nightfall: {
    label: 'Always Defect',
    hint: 'nothing good happens after dark',
    posture: () => 'attack',
  },

  /* 11 — Harrington: booms early by exploiting the forgiving, then collapses
   * once nobody is left to exploit. Hard early, mirror afterwards. */
  fastburn: {
    label: 'Harrington',
    hint: 'burns bright, burns out',
    posture: (h) => (h.round <= 20 ? 'attack' : h.lastTwo[0] ? 'attack' : 'mild'),
  },

  /* 12 — Generous Tit for Tat: mirrors, but lets one hit in ten go, which
   * breaks the endless revenge loops that noise causes. */
  kindecho: {
    label: 'Generous Tit for Tat',
    hint: 'a mirror that forgives one in ten',
    posture: (h) => (h.lastTwo[0] && h.rnd() > 0.1 ? 'attack' : 'mild'),
  },
};

export const STRATEGY_NAMES = Object.keys(STRATEGIES);

/** Fresh history for one match. */
export const newHistory = () => ({
  round: 0,
  lastTwo: [false, false],   // [previous exchange, the one before]
  everAggressive: false,
  quietRounds: 0,
  myCards: 7,
  fewestOther: 7,
  rnd: Math.random,
});

/**
 * Fold one observation into the history. Call once per turn of ours, before
 * asking for a posture.
 */
export function observe(h, { aggressive, myCards, fewestOther }) {
  h.round += 1;
  h.lastTwo = [aggressive, h.lastTwo[0]];
  if (aggressive) { h.everAggressive = true; h.quietRounds = 0; }
  else h.quietRounds += 1;
  if (Number.isFinite(myCards)) h.myCards = myCards;
  if (Number.isFinite(fewestOther)) h.fewestOther = fewestOther;
  return h;
}

/**
 * Pick a card from the playable ones to match the posture. Attack mode takes
 * the nastiest card available (+4 over +2 over skip/reverse); mild mode takes
 * a plain card and keeps attack cards in hand for later. Returns null when
 * nothing is playable, which means draw.
 */
export function chooseCard(hand = [], posture = 'mild') {
  const playable = hand.filter((c) => c.playable);
  if (!playable.length) return null;

  const rank = (name) => {
    if (/draw\s*(four|4)|\+\s*4/i.test(name)) return 3;
    if (/draw\s*(two|2)|\+\s*2/i.test(name)) return 2;
    if (/skip|reverse|block/i.test(name)) return 1;
    return 0;
  };

  const sorted = [...playable].sort((a, b) => rank(a.name) - rank(b.name));
  return posture === 'attack' ? sorted[sorted.length - 1] : sorted[0];
}

/** Resolve a strategy by name, or by the bot's own username. */
export function resolveStrategy(name = '') {
  const key = String(name).toLowerCase();
  return STRATEGIES[key] ? { key, ...STRATEGIES[key] } : null;
}
