import assert from 'node:assert/strict';
import test from 'node:test';
import { isBlockedOpeningSymbol } from './trading-restrictions';

test('XAUUSD broker decorations are allowed while other XAU symbols and feeds remain blocked', () => {
  for (const symbol of ['XAUUSD', 'XAUUSD.m', 'mXauUsd.pro']) {
    assert.equal(isBlockedOpeningSymbol(symbol), false, symbol);
  }
  for (const symbol of ['XAUJPY', 'HYPERLIQUID:XAUUSD', 'HYPERLIQUID:XAU']) {
    assert.equal(isBlockedOpeningSymbol(symbol), true, symbol);
  }
});
