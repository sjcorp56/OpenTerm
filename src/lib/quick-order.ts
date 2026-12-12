import { validateDrag } from '../../shared/order-plan';
import type { SymbolSpec, TradeRequest } from '../../shared/protocol';

export interface QuickOrderDraft {
  side: 'buy' | 'sell';
  volume: number;
  sl: number | null;
  tp: number | null;
  spec: SymbolSpec;
}

export function priceStep(spec: SymbolSpec): number {
  return spec.tickSize && spec.tickSize > 0 ? spec.tickSize : spec.point;
}

export function snapPrice(price: number, step: number, digits: number): number {
  return Number((Math.round(price / step) * step).toFixed(digits));
}

export function quickVolumeProblem(volume: number, spec: Pick<SymbolSpec, 'volumeMin' | 'volumeMax' | 'volumeStep'>): string | null {
  const { volumeMin, volumeMax, volumeStep } = spec;
  if (!Number.isFinite(volume) || !(volume > 0 && volume >= volumeMin && volume <= volumeMax && Number.isFinite(volumeStep) && volumeStep > 0)
    || Math.abs(volume / volumeStep - Math.round(volume / volumeStep)) > 1e-7) {
    return `Use ${volumeMin}–${volumeMax} lots in steps of ${volumeStep}.`;
  }
  return null;
}

export function quickOrderProblem(draft: QuickOrderDraft, quote: { bid: number; ask: number } | undefined): string | null {
  const volumeProblem = quickVolumeProblem(draft.volume, draft.spec);
  if (volumeProblem) return volumeProblem;
  if (!quote || !(quote.bid > 0 && quote.ask >= quote.bid && Number.isFinite(quote.ask))) return 'Waiting for a live quote.';
  const { side, sl, tp, spec } = draft;
  const entry = side === 'buy' ? quote.ask : quote.bid;
  const exit = side === 'buy' ? quote.bid : quote.ask;
  const step = priceStep(spec);
  const levels = [sl, tp].filter((price): price is number => price !== null);
  if (levels.some((price) => !Number.isFinite(price) || Math.abs(price - snapPrice(price, step, spec.digits)) > step * 1e-6)) return 'Use prices on the broker’s tick grid.';
  return (sl === null ? null : validateDrag({ kind: 'sl', side, price: sl, reference: exit }))
    ?? (tp === null ? null : validateDrag({ kind: 'tp', side, price: tp, reference: entry }))
    ?? (sl === exit || tp === entry ? 'Move SL and TP away from the quote.' : null)
    ?? (levels.some((price) => Math.abs(price - exit) + step * 1e-6 < spec.stopsLevel * spec.point)
      ? 'Move SL or TP farther from the current quote to meet the broker’s minimum distance.' : null);
}

export function quickOrderRequest(symbol: string, draft: QuickOrderDraft): TradeRequest {
  return {
    action: 'deal', symbol, type: draft.side, volume: draft.volume,
    ...(draft.sl === null ? {} : { sl: draft.sl }),
    ...(draft.tp === null ? {} : { tp: draft.tp }),
  };
}
