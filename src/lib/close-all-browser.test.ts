import assert from 'node:assert/strict';
import test from 'node:test';
import { account, position } from '../../electron/automation-fixtures';
import type { TradeRequest, TradeResult } from '../../shared/protocol';

const profileId = 'wss://fake|1';
const sent: TradeRequest[] = [];
let positions = [position({ ticket: 1 }), position({ ticket: 2, side: 'sell' })];
let respond: (request: TradeRequest) => TradeResult | Promise<TradeResult> = () => ({ retcode: 10009, isSuccess: true, comment: 'Done' });
const terminal = {
  request: async (method: string, request: TradeRequest) => {
    if (method === 'trade.snapshot') return { account: account(), orders: [], positions };
    if (method !== 'order.send') throw new Error(`Unexpected request: ${method}`);
    sent.push(request);
    return respond(request);
  },
};
Object.defineProperty(globalThis, 'window', { configurable: true, value: { terminal } });
const loaded = Promise.all([import('./close-all-browser'), import('./session')]);

test('browser close all submits each position sequentially', async () => {
  const [{ closeAllBrowserPositions }, { session }] = await loaded;
  session.set({ profileId, account: account() });
  sent.length = 0;
  let release!: (result: TradeResult) => void;
  const first = new Promise<TradeResult>((resolve) => { release = resolve; });
  respond = (request) => request.position === 1 ? first : { retcode: 10009, isSuccess: true, comment: 'Done' };

  const closing = closeAllBrowserPositions(profileId);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(sent.map((request) => request.position), [1]);
  release({ retcode: 10009, isSuccess: true, comment: 'Done' });
  await closing;
  assert.deepEqual(sent.map((request) => [request.position, request.type]), [[1, 'sell'], [2, 'buy']]);
  assert.equal(session.get().lastTrade?.isSuccess, true);
});

test('browser close by symbol leaves other symbols untouched', async () => {
  const [{ closeAllBrowserPositions }, { session }] = await loaded;
  session.set({ profileId, account: account() });
  sent.length = 0;
  positions = [position({ ticket: 1 }), position({ ticket: 2, symbol: 'GBPUSD' }), position({ ticket: 3, side: 'sell' })];
  respond = () => ({ retcode: 10009, isSuccess: true, comment: 'Done' });
  await closeAllBrowserPositions(profileId, 'EURUSD');
  assert.deepEqual(sent.map((request) => [request.position, request.symbol]), [[1, 'EURUSD'], [3, 'EURUSD']]);
  await assert.rejects(closeAllBrowserPositions(profileId, ''), /symbol is required/);
});

test('browser close all stops and reports a failed or unknown result', async () => {
  const [{ closeAllBrowserPositions }, { session }] = await loaded;
  session.set({ profileId, account: account() });
  sent.length = 0;
  respond = () => ({ retcode: 0, isSuccess: false, comment: 'Order outcome may be unknown' });

  await assert.rejects(closeAllBrowserPositions(profileId), /outcome may be unknown/);
  assert.deepEqual(sent.map((request) => request.position), [1]);
  assert.equal(session.get().lastTrade?.isSuccess, false);
});

test('browser close all stops if the active account changes', async () => {
  const [{ closeAllBrowserPositions }, { session }] = await loaded;
  session.set({ profileId, account: account() });
  sent.length = 0;
  respond = () => {
    session.set({ profileId: 'wss://other|2', account: account({ login: 2 }) });
    return { retcode: 10009, isSuccess: true, comment: 'Done' };
  };

  await assert.rejects(closeAllBrowserPositions(profileId), /Account changed/);
  assert.deepEqual(sent.map((request) => request.position), [1]);
});
