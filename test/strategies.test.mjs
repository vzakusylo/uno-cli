import test from 'node:test';
import assert from 'node:assert/strict';
import { STRATEGIES, newHistory, observe, chooseCard, isAttack, readOpponent } from '../strategies.js';

function sequence(name, pattern, rnd = 0.25, cards = {}) {
  const history = newHistory();
  history.rnd = () => rnd;
  return Array.from(pattern, (hit) => {
    observe(history, { aggressive: hit === '1', ...cards });
    const posture = STRATEGIES[name].posture(history);
    return { attack: 'A', mild: 'm' }[posture] ?? '?';
  }).join('');
}

const mirror = 'mAmAAmmmmm';
const expected = {
  twicebit: 'mmmmAmmmmm',
  coinflip: 'AAAAAAAAAA',
  elephant: 'mAAAAAAAAA',
  slyecho: mirror,
  roundfifty: mirror,
  withheld: 'mAmAAmmmmA',
  echoback: mirror,
  firstpoke: 'AAmAAmmmmm',
  sunshine: 'mmmmmmmmmm',
  nightfall: 'AAAAAAAAAA',
  fastburn: 'AAAAAAAAAA',
  kindecho: mirror,
};

for (const [name, postures] of Object.entries(expected)) {
  test(`${name} responds to isolated, consecutive and long-absent hits`, () => {
    assert.equal(sequence(name, '0101100000'), postures);
  });
}

test('round-based strategies probe or change behavior on the promised turn', () => {
  assert.equal(sequence('roundfifty', '0'.repeat(52)), 'm'.repeat(49) + 'Amm');
  assert.equal(sequence('fastburn', '0'.repeat(21) + '10'), 'A'.repeat(20) + 'mAm');
  assert.equal(sequence('firstpoke', '00000'), 'AAmAm');
  assert.equal(sequence('firstpoke', '01000'), 'AAmmm');
});

test('random branches and withheld card disadvantage affect posture', () => {
  assert.equal(sequence('coinflip', '01', 0.75), 'mm');
  assert.equal(sequence('slyecho', '00', 0.05), 'AA');
  assert.equal(sequence('kindecho', '01', 0.05), 'mm');
  assert.equal(sequence('withheld', '00000', 0.75), 'mmmmm');
  assert.equal(sequence('withheld', '0', 0.75, { myCards: 8, fewestOther: 4 }), 'A');
});

test('chooseCard ranks only playable cards by posture', () => {
  const [four, two, skip, plain] = ['Wild Draw Four', 'Red Draw Two', 'Red Skip', 'Red 5']
    .map((name) => ({ name, playable: true }));
  const hand = [skip, four, plain, two];
  assert.equal(chooseCard(hand, 'attack'), four);
  assert.equal(chooseCard(hand, 'mild'), plain);
  assert.equal(chooseCard([{ ...four, playable: false }, two], 'attack'), two);
  assert.equal(chooseCard([{ ...plain, playable: false }, skip], 'mild'), skip);
  assert.equal(chooseCard([{ ...four, playable: false }]), null);
});

test('plain wilds are not attacks, unlike draw wilds', () => {
  for (const name of ['Wild', 'Wild Change Color', 'Colour Change']) {
    assert.equal(isAttack(name), false);
  }
  for (const name of ['Wild Draw Four', 'Blue +2', 'Red Reverse', 'Green Skip']) {
    assert.equal(isAttack(name), true);
  }
});

test('readOpponent stops at our move without treating longer names as ours', () => {
  const activity = ['rival played Draw Four', '  Echo played Red 7'];
  assert.deepEqual(readOpponent(activity, 'echo'), { aggressive: false, sawTheirs: false });
  assert.deepEqual(readOpponent([...activity, 'rival played Wild'], 'echo'), {
    aggressive: false, sawTheirs: true,
  });
  assert.deepEqual(readOpponent([...activity, 'echobot played Skip'], 'echo'), {
    aggressive: true, sawTheirs: true,
  });
});
