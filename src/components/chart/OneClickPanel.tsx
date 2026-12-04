import { useRef, useState } from 'react';
import { formatPrice, formatVolume, roundToStep } from '../../lib/format';
import { log, session } from '../../lib/session';
import { useVenue } from '../../lib/trading-venue';
import { useStore } from '../../lib/store';
import { quickTradeProblem, type QuickTradePlan, type QuickTradeSide } from '../../lib/quick-trade-plan';

interface QuickTradePanelProps {
  bid: number | undefined;
  ask: number | undefined;
  digits: number;
  volumeMin: number;
  volumeMax: number;
  volumeStep: number;
  canTrade: boolean;
  volume: number;
  onVolume: (volume: number) => void;
  plan: QuickTradePlan | null;
  symbol: string;
  onSelectSide: (side: QuickTradeSide) => void;
  onCancel: () => void;
  problem: string | null;
  sendError: string | null;
  isSending: boolean;
  onSending: (isSending: boolean) => void;
  onTrade: (side: QuickTradeSide, volume: number) => Promise<void>;
}

// Sell and buy at market with a volume between them, on the chart. The live One-Click panel and
// the backtest's panel are the same strip over different brokers.
export function QuickTradePanel({ bid, ask, digits, volumeMin, volumeMax, volumeStep, canTrade, volume, onVolume, plan, symbol, onSelectSide, onCancel, problem, sendError, isSending, onSending, onTrade }: QuickTradePanelProps) {
  const pending = useRef(false);

  const trade = async () => {
    if (!plan || pending.current || isSending || !canTrade || problem) return;
    pending.current = true;
    onSending(true);
    try {
      await onTrade(plan.side, volume);
    } finally {
      onSending(false);
      pending.current = false;
    }
  };

  const adjust = (delta: number) => onVolume(roundToStep(Math.min(volumeMax, Math.max(volumeMin, volume + delta)), volumeStep));

  return (
    <div className="one-click" onMouseDown={(event) => event.stopPropagation()}>
      {(plan || sendError) && <div className="one-click-status" role="status">{problem ?? sendError ?? (plan && plan.sl === undefined && plan.tp === undefined ? 'No SL or TP set.' : 'SL / TP estimates exclude fees and slippage.')}</div>}
      <div className="one-click-order">
        <button type="button" className="one-click-side is-sell" disabled={isSending} aria-pressed={plan?.side === 'sell'} onClick={() => onSelectSide('sell')}>
          <span>SELL</span>
          <strong>{formatPrice(bid, digits)}</strong>
        </button>
        <div className="one-click-volume">
          <button disabled={isSending} onClick={() => adjust(-volumeStep)} aria-label="Decrease volume">-</button>
          <input
            value={volume}
            type="number"
            step={volumeStep}
            aria-label="Volume"
            disabled={isSending}
            onChange={(event) => onVolume(Number(event.target.value) || volumeStep)}
          />
          <button disabled={isSending} onClick={() => adjust(volumeStep)} aria-label="Increase volume">+</button>
        </div>
        <button type="button" className="one-click-side is-buy" disabled={isSending} aria-pressed={plan?.side === 'buy'} onClick={() => onSelectSide('buy')}>
          <span>BUY</span>
          <strong>{formatPrice(ask, digits)}</strong>
        </button>
      </div>
      <div className="one-click-actions">
        <button type="button" className="one-click-confirm" data-side={plan?.side} disabled={!plan || !canTrade || isSending || !!problem} aria-busy={isSending} onClick={() => void trade()}>
          {isSending ? <><span className="spinner" aria-hidden /> Sending…</> : plan ? `Confirm ${plan.side.toUpperCase()} ${volume} ${symbol}` : 'Confirm order'}
        </button>
        {plan && <button type="button" className="one-click-cancel" disabled={isSending} onClick={() => { if (!pending.current && !isSending) onCancel(); }}>Cancel</button>}
      </div>
    </div>
  );
}

interface OneClickPanelProps {
  symbol: string;
  digits: number;
  // The chart takes part in the running backtest, so the panel trades its simulated account.
  isBacktesting: boolean;
  volume: number;
  onVolume: (volume: number) => void;
  plan: QuickTradePlan | null;
  onPlan: (plan: QuickTradePlan | null) => void;
  onSelectSide: (side: QuickTradeSide) => void;
  isSending: boolean;
  onSending: (isSending: boolean) => void;
}

export function OneClickPanel({ symbol, digits, isBacktesting, volume, onVolume, plan, onPlan, onSelectSide, isSending, onSending }: OneClickPanelProps) {
  const venue = useVenue(isBacktesting);
  const tick = venue.quotes[symbol];
  const spec = useStore(session, (state) => state.symbols[symbol]);
  const [sendError, setSendError] = useState<string | null>(null);

  const minimumGap = (spec?.stopsLevel ?? 0) * (spec?.point ?? 10 ** -digits);
  const volumeProblem = !Number.isFinite(volume) || volume < (spec?.volumeMin ?? 0.01) || volume > (spec?.volumeMax ?? 100) || Math.abs(volume / (spec?.volumeStep || 0.01) - Math.round(volume / (spec?.volumeStep || 0.01))) > 1e-6 ? 'Volume is outside the allowed range or step.' : null;
  const problem = plan ? volumeProblem ?? quickTradeProblem(plan, tick, minimumGap) : null;

  const trade = async (side: QuickTradeSide, volume: number) => {
    setSendError(null);
    if (!plan || !venue.canTrade || side !== plan.side || volumeProblem || quickTradeProblem(plan, tick, minimumGap)) {
      setSendError('Check the trade direction, volume and levels.');
      return;
    }
    try {
      const result = await venue.sendOrder({ action: 'deal', symbol, type: side, volume, ...(plan?.sl !== undefined ? { sl: plan.sl } : {}), ...(plan?.tp !== undefined ? { tp: plan.tp } : {}) });
      if (!result.isSuccess) {
        setSendError(result.comment);
        log(`one click ${side} ${formatVolume(volume)} ${symbol} failed: ${result.comment}`, 'Trades');
      } else onPlan(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setSendError(`${message} Check your positions before retrying; the order outcome may be unknown.`);
      log(`one click ${side} ${formatVolume(volume)} ${symbol} failed: ${message}`, 'Trades');
    }
  };

  return <QuickTradePanel bid={tick?.bid} ask={tick?.ask} digits={digits} volumeMin={spec?.volumeMin ?? 0.01} volumeMax={spec?.volumeMax ?? 100} volumeStep={spec?.volumeStep ?? 0.01} canTrade={venue.canTrade} volume={volume} onVolume={(value) => { setSendError(null); onVolume(value); }} plan={plan} symbol={symbol} onSelectSide={(side) => { setSendError(null); onSelectSide(side); }} onCancel={() => { setSendError(null); onPlan(null); }} problem={problem} sendError={sendError} isSending={isSending} onSending={onSending} onTrade={trade} />;
}
