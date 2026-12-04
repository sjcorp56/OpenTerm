import assert from 'node:assert/strict';
import { test } from 'node:test';
import { quickTradeProblem, selectQuickTradeSide } from './quick-trade-plan';

const quote = { bid: 1.1, ask: 1.1002 };

test('switching direction clears levels but selecting the same direction keeps them', () => {
  const buy = { side: 'buy' as const, sl: 1.099, tp: 1.101 };
  assert.deepEqual(selectQuickTradeSide(null, 'buy'), { side: 'buy' });
  assert.deepEqual(selectQuickTradeSide(buy, 'buy'), buy);
  assert.deepEqual(selectQuickTradeSide(buy, 'sell'), { side: 'sell' });
});

test('validates stops against the current close quote for both sides', () => {
  assert.equal(quickTradeProblem({ side: 'buy', sl: 1.099, tp: 1.101 }, quote, 0), null);
  assert.equal(quickTradeProblem({ side: 'sell', sl: 1.101, tp: 1.099 }, quote, 0), null);
  assert.match(quickTradeProblem({ side: 'buy', sl: 1.1 }, quote, 0)!, /wrong side/);
  assert.match(quickTradeProblem({ side: 'sell', tp: 1.1002 }, quote, 0)!, /wrong side/);
  assert.match(quickTradeProblem({ side: 'buy', tp: 1.099 }, quote, 0)!, /wrong side/);
  assert.match(quickTradeProblem({ side: 'sell', sl: 1.1 }, quote, 0)!, /wrong side/);
});

test('rejects invalid quotes, levels and insufficient stop distances', () => {
  assert.match(quickTradeProblem({ side: 'buy' }, undefined, 0)!, /quote/);
  assert.match(quickTradeProblem({ side: 'buy' }, { bid: 1.2, ask: 1.1 }, 0)!, /quote/);
  assert.match(quickTradeProblem({ side: 'buy', sl: Number.NaN }, quote, 0)!, /positive/);
  assert.match(quickTradeProblem({ side: 'buy', sl: 0 }, quote, 0)!, /positive/);
  assert.match(quickTradeProblem({ side: 'buy', sl: 1.0999 }, quote, 0.0002)!, /minimum/);
  assert.equal(quickTradeProblem({ side: 'buy', sl: 1.0998 }, quote, 0.0002), null);
});
