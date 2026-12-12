import { useState } from 'react';
import { formatPrice, formatVolume, roundToStep } from '../../lib/format';
import { log, session } from '../../lib/session';
import { useVenue } from '../../lib/trading-venue';
import { useStore } from '../../lib/store';

interface QuickTradePanelProps {
  bid: number | undefined;
  ask: number | undefined;
  digits: number;
  volumeMin: number;
  volumeMax: number;
  volumeStep: number;
  canTrade: boolean;
  onTrade: (side: 'buy' | 'sell', volume: number) => Promise<void>;
  onVolumeChange?: (volume: number) => void;
  isVolumeDisabled?: boolean;
}

// Sell and buy at market with a volume between them, on the chart. The live One-Click panel and
// the backtest's panel are the same strip over different brokers.
export function QuickTradePanel({ bid, ask, digits, volumeMin, volumeMax, volumeStep, canTrade, onTrade, onVolumeChange, isVolumeDisabled }: QuickTradePanelProps) {
  const [volume, setVolume] = useState('0.01');
  const [pendingSide, setPendingSide] = useState<'buy' | 'sell' | null>(null);
  const isQuoted = bid !== undefined && ask !== undefined;
  const isPositiveVolume = Number.isFinite(Number(volume)) && Number(volume) > 0;

  const trade = async (side: 'buy' | 'sell') => {
    setPendingSide(side);
    try {
      await onTrade(side, Number(volume));
    } finally {
      setPendingSide(null);
    }
  };

  const changeVolume = (value: string) => {
    setVolume(value);
    onVolumeChange?.(Number(value));
  };
  const adjust = (delta: number) => changeVolume(String(roundToStep(Math.min(volumeMax, Math.max(volumeMin, Number(volume) + delta)), volumeStep)));
  const volumeDisabled = isVolumeDisabled || !!pendingSide;

  return (
    <div className="one-click" onMouseDown={(event) => event.stopPropagation()}>
      <button className="one-click-side is-sell" disabled={!canTrade || !!pendingSide || !isQuoted || !isPositiveVolume} aria-busy={pendingSide === 'sell'} onClick={() => trade('sell')}>
        <span>{pendingSide === 'sell' && <span className="spinner" aria-hidden />}SELL</span>
        <strong>{formatPrice(bid, digits)}</strong>
      </button>
      <div className="one-click-volume">
        <button disabled={volumeDisabled} onClick={() => adjust(-volumeStep)} aria-label="Decrease volume">-</button>
        <input
          value={volume}
          type="number"
          step={volumeStep}
          aria-label="Volume"
          disabled={volumeDisabled}
          onChange={(event) => changeVolume(event.target.value)}
        />
        <button disabled={volumeDisabled} onClick={() => adjust(volumeStep)} aria-label="Increase volume">+</button>
      </div>
      <button className="one-click-side is-buy" disabled={!canTrade || !!pendingSide || !isQuoted || !isPositiveVolume} aria-busy={pendingSide === 'buy'} onClick={() => trade('buy')}>
        <span>{pendingSide === 'buy' && <span className="spinner" aria-hidden />}BUY</span>
        <strong>{formatPrice(ask, digits)}</strong>
      </button>
    </div>
  );
}

interface OneClickPanelProps {
  symbol: string;
  digits: number;
  // The chart takes part in the running backtest, so the panel trades its simulated account.
  isBacktesting: boolean;
}

export function OneClickPanel({ symbol, digits, isBacktesting }: OneClickPanelProps) {
  const venue = useVenue(isBacktesting);
  const tick = venue.quotes[symbol];
  const spec = useStore(session, (state) => state.symbols[symbol]);

  const trade = async (side: 'buy' | 'sell', volume: number) => {
    const result = await venue.sendOrder({ action: 'deal', symbol, type: side, volume });
    if (!result.isSuccess) {
      log(`one click ${side} ${formatVolume(volume)} ${symbol} failed: ${result.comment}`, 'Trades');
    }
  };

  return <QuickTradePanel bid={tick?.bid} ask={tick?.ask} digits={digits} volumeMin={spec?.volumeMin ?? 0.01} volumeMax={spec?.volumeMax ?? 100} volumeStep={spec?.volumeStep ?? 0.01} canTrade={venue.canTrade} onTrade={trade} />;
}
