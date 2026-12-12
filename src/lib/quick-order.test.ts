import assert from 'node:assert/strict';
import test from 'node:test';
import { eurusdSpec } from '../../electron/automation-fixtures';
import { quickOrderProblem, quickOrderRequest, quickVolumeProblem } from './quick-order';

test('quick order volume must meet broker limits and increments', () => {
  const spec = { volumeMin: 0.01, volumeMax: 10, volumeStep: 0.01 };
  assert.equal(quickVolumeProblem(0.01, spec), null);
  assert.equal(quickVolumeProblem(1.23, spec), null);
  assert.equal(quickVolumeProblem(10, spec), null);
  for (const volume of [0, 10.01, 0.015, NaN, Infinity]) {
    assert.match(quickVolumeProblem(volume, spec)!, /Use 0.01–10 lots in steps of 0.01/);
  }
  assert.notEqual(quickVolumeProblem(1, { ...spec, volumeStep: 0 }), null);
  assert.notEqual(quickVolumeProblem(1, { ...spec, volumeStep: Infinity }), null);
  assert.notEqual(quickVolumeProblem(0, { ...spec, volumeMin: 0 }), null);
});

test('quick order accepts optional levels and omits unset levels from the request', () => {
  const quote = { bid: 1.1, ask: 1.1001 };
  const draft = { side: 'buy' as const, volume: 0.01, sl: null, tp: null, spec: eurusdSpec };
  const slOnly = { ...draft, sl: 1.099 };
  const tpOnly = { ...draft, tp: 1.101 };
  const both = { ...slOnly, tp: 1.101 };
  for (const candidate of [draft, slOnly, tpOnly, both]) assert.equal(quickOrderProblem(candidate, quote), null);
  const base = { action: 'deal', symbol: 'EURUSD', type: 'buy', volume: 0.01 };
  assert.deepEqual(quickOrderRequest('EURUSD', draft), base);
  assert.deepEqual(quickOrderRequest('EURUSD', slOnly), { ...base, sl: 1.099 });
  assert.deepEqual(quickOrderRequest('EURUSD', tpOnly), { ...base, tp: 1.101 });
  assert.deepEqual(quickOrderRequest('EURUSD', both), { ...base, sl: 1.099, tp: 1.101 });
  assert.notEqual(quickOrderProblem(both, { bid: 1.101, ask: 1.1011 }), null);
  assert.notEqual(quickOrderProblem({ ...draft, sl: 1.101 }, quote), null);
  assert.notEqual(quickOrderProblem({ ...draft, tp: 1.099 }, quote), null);
});

test('quick order validates manually placed sell levels', () => {
  const quote = { bid: 1.1, ask: 1.1001 };
  const draft = { side: 'sell' as const, volume: 0.01, sl: 1.101, tp: 1.099, spec: eurusdSpec };
  assert.equal(quickOrderProblem(draft, quote), null);
  assert.notEqual(quickOrderProblem({ ...draft, sl: 1.099 }, quote), null);
  assert.notEqual(quickOrderProblem({ ...draft, tp: 1.101 }, quote), null);
});
