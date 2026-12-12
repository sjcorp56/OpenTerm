import type { TradeRequest } from '../shared/protocol';
import { isBlockedOpeningSymbol } from '../shared/trading-restrictions';

export function openingRestriction(symbol: string | undefined): string | null {
  return symbol && isBlockedOpeningSymbol(symbol)
    ? `New positions and pending orders are blocked for ${symbol} because its name contains XAU.`
    : null;
}

export function restrictedTradeRefusal(request: TradeRequest): string | null {
  if (request.action === 'pending' || request.action === 'deal' && !request.position) {
    return openingRestriction(request.symbol);
  }
  return null;
}
