import type { VenueQuote } from './trading-venue';

export type QuickTradeSide = 'buy' | 'sell';

export interface QuickTradePlan {
  side: QuickTradeSide;
  sl?: number;
  tp?: number;
}

export function selectQuickTradeSide(plan: QuickTradePlan | null, side: QuickTradeSide): QuickTradePlan {
  return plan?.side === side ? plan : { side };
}

export function quickTradeProblem(plan: QuickTradePlan, quote: VenueQuote | undefined, minimumGap: number): string | null {
  if (!quote || !Number.isFinite(quote.bid) || !Number.isFinite(quote.ask) || quote.bid <= 0 || quote.ask <= 0 || quote.ask < quote.bid) return 'Waiting for a valid quote.';
  const reference = plan.side === 'buy' ? quote.bid : quote.ask;
  for (const [kind, price] of [['SL', plan.sl], ['TP', plan.tp]] as const) {
    if (price === undefined) continue;
    if (!Number.isFinite(price) || price <= 0) return `${kind} must be a positive price.`;
    const direction = plan.side === 'buy' ? 1 : -1;
    const distance = (kind === 'SL' ? reference - price : price - reference) * direction;
    if (distance <= 0) return `${kind} is on the wrong side of the current close price.`;
    const tolerance = Number.EPSILON * Math.max(Math.abs(reference), Math.abs(price), Math.abs(minimumGap)) * 8;
    if (distance < Math.max(0, minimumGap) - tolerance) return `${kind} is closer than the broker's minimum stop distance.`;
  }
  return null;
}
