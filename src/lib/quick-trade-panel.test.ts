import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { QuickTradePanel } from '../components/chart/OneClickPanel';

Object.defineProperty(globalThis, 'window', {
  configurable: true,
  value: { terminal: { platform: 'linux', on: () => () => undefined, request: async () => [] } },
});

const panel = import('../components/chart/OneClickPanel');

const props: ComponentProps<typeof QuickTradePanel> = {
  bid: 1.1, ask: 1.1002, digits: 5, volumeMin: 0.01, volumeMax: 100, volumeStep: 0.01,
  canTrade: true, volume: 0.01, onVolume: () => undefined, plan: null, symbol: 'EURUSD',
  onSelectSide: () => undefined, onCancel: () => undefined, problem: null, sendError: null, isSending: false,
  onSending: () => undefined, onTrade: async () => undefined,
};

test('confirmation is disabled until a direction is selected', async () => {
  const { QuickTradePanel } = await panel;
  const html = renderToStaticMarkup(createElement(QuickTradePanel, props));
  assert.match(html, /class="one-click-confirm"[^>]*disabled/);
  assert.match(html, />Confirm order<\/button>/);
  assert.match(html, /class="one-click-side is-sell"[^>]*aria-pressed="false"/);
  assert.match(html, /class="one-click-side is-buy"[^>]*aria-pressed="false"/);
  assert.doesNotMatch(html, /class="one-click-cancel"/);
});

test('confirmation identifies the selected order and is disabled for invalid or pending orders', async () => {
  const { QuickTradePanel } = await panel;
  const selected = { ...props, plan: { side: 'buy' as const, sl: 1.099 } };
  const html = renderToStaticMarkup(createElement(QuickTradePanel, selected));
  assert.match(html, /class="one-click-side is-buy"[^>]*aria-pressed="true"/);
  assert.match(html, /class="one-click-confirm"[^>]*data-side="buy"/);
  assert.match(html, /class="one-click-cancel"[^>]*>Cancel<\/button>/);
  assert.match(html, /class="one-click-confirm"[^>]*>Confirm BUY 0.01 EURUSD<\/button>/);
  const sell = renderToStaticMarkup(createElement(QuickTradePanel, { ...props, plan: { side: 'sell' } }));
  assert.match(sell, /class="one-click-confirm"[^>]*data-side="sell"/);
  for (const patch of [{ problem: 'Invalid stop' }, { isSending: true }, { canTrade: false }]) {
    const disabled = renderToStaticMarkup(createElement(QuickTradePanel, { ...selected, ...patch }));
    assert.match(disabled, /class="one-click-confirm"[^>]*disabled/);
  }
  const sending = renderToStaticMarkup(createElement(QuickTradePanel, { ...selected, isSending: true }));
  assert.match(sending, /class="one-click-cancel"[^>]*disabled/);
});
