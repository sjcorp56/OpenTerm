import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { SessionPool, type TradeGate, type TradingLink } from './session-pool';
import { FakeLink } from './automation-fixtures';

class GatedLink extends EventEmitter {
  gate?: TradeGate;
  setTradeGate(gate: TradeGate | undefined) { this.gate = gate; }
}

test('every trade on the window link is refused for a data feed market before any other admission', () => {
  const ui = new GatedLink();
  const pool = new SessionPool(ui as unknown as TradingLink, () => undefined, () => new GatedLink() as unknown as TradingLink);
  pool.setAdmission(() => 'equity guard');
  assert.equal(ui.gate?.({ action: 'deal', symbol: 'HYPERLIQUID:BTC', type: 'buy', volume: 1 }), 'BTC is market data from another feed and cannot be traded on this account');
  assert.equal(ui.gate?.({ action: 'deal', symbol: 'BTCUSD', type: 'buy', volume: 1 }), null, 'no account is active, so admission is not asked');
  assert.equal(ui.gate?.({ action: 'remove', order: 7 }), null);
});

test('XAUUSD openings are allowed on active and background accounts while other XAU pairs remain blocked', async () => {
  const ui = new FakeLink();
  const pool = new SessionPool(ui, () => ({ platform: 'mt5', login: 1, password: 'fixture', endpoint: 'wss://fixture' }), () => new FakeLink());
  pool.afterUiChange('active', null);
  const background = await pool.acquire('other', 'test');
  try {
    for (const link of [ui, background]) {
      assert.equal((await link.request('order.send', { action: 'deal', symbol: 'mXauUsd.pro', type: 'buy', volume: 1 })).isSuccess, true);
      assert.equal((await link.request('order.send', { action: 'pending', symbol: 'XAUUSD', type: 'buyLimit', volume: 1 })).isSuccess, true);
      await assert.rejects(link.request('order.send', { action: 'deal', symbol: 'XAUJPY', type: 'buy', volume: 1 }), /blocked.*XAU/i);
      await assert.rejects(link.request('order.send', { action: 'pending', symbol: 'XAUJPY', type: 'buyLimit', volume: 1 }), /blocked.*XAU/i);
      assert.equal((await link.request('order.send', { action: 'deal', symbol: 'XAUJPY', position: 1, type: 'sell', volume: 1 })).isSuccess, true);
      assert.equal((await link.request('order.send', { action: 'sltp', symbol: 'XAUJPY', position: 1, sl: 1 })).isSuccess, true);
      assert.equal((await link.request('order.send', { action: 'remove', order: 1 })).isSuccess, true);
      assert.equal((await link.request('order.send', { action: 'deal', symbol: 'EURUSD', type: 'buy', volume: 1 })).isSuccess, true);
    }
  } finally {
    pool.shutdown();
  }
});
