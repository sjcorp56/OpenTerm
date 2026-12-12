import assert from 'node:assert/strict';
import test from 'node:test';

const now = Math.floor(Date.now() / 60_000) * 60;
const bars = Array.from({ length: 400 }, (_, index) => ({
  time: now - (399 - index) * 60,
  open: 1, high: 1, low: 1, close: 1, volume: 1,
}));
const requests: Array<{ symbol: string; timeframe: string; count: number }> = [];
const terminal = {
  request: async (_method: string, params: { symbol: string; timeframe: string; count: number }) => {
    requests.push(params);
    return bars;
  },
};
Object.defineProperty(globalThis, 'window', { configurable: true, value: { terminal } });

const loaded = Promise.all([import('./mt5-provider'), import('./session')]);

test('broker history respects the requested size and can page to older bars', async () => {
  const [{ mt5Provider }, { session }] = await loaded;
  session.set({ link: { url: '', state: 'open' } });

  const initial = await mt5Provider.getBars('EURUSD', '1', { limit: 200 });
  assert.equal(requests[0].count, 200);
  assert.equal(initial.length, 200);
  assert.equal(initial[0].time, bars[200].time * 1000);

  const older = await mt5Provider.getBars('EURUSD', '1', { to: initial[0].time, limit: 200 });
  assert.ok(requests[1].count > 200);
  assert.equal(older.length, 200);
  assert.equal(older.at(-1)?.time, bars[199].time * 1000);
});

test('seconds history respects the requested size when loading and paging', async () => {
  const [{ mt5Provider, tickBars }] = await loaded;
  tickBars.clear();
  for (let second = 0; second < 400; second++) tickBars.add('EURUSD', second * 1000, 1);

  const initial = await mt5Provider.getBars('EURUSD', '1s', { limit: 200 });
  assert.equal(initial.length, 200);
  assert.equal(initial[0].time, 200_000);

  const older = await mt5Provider.getBars('EURUSD', '1s', { to: initial[0].time, limit: 200 });
  assert.equal(older.length, 200);
  assert.equal(older.at(-1)?.time, 199_000);
});
