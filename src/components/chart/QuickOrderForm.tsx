import { useId, useState } from 'react';
import { formatVolume, roundToStep } from '../../lib/format';

type Side = 'buy' | 'sell';

interface QuickOrderFormProps {
  bid: number | undefined;
  ask: number | undefined;
  volumeMin: number;
  volumeMax: number;
  volumeStep: number;
  canTrade: boolean;
  side?: Side;
  isSending?: boolean;
  isUnknown?: boolean;
  problem?: string | null;
  error?: string;
  onSelect: (side: Side, volume: number) => Promise<void>;
  onVolumeChange: (volume: number) => void;
  onConfirm: () => void;
  onCancel: () => void;
}

export function QuickOrderForm({ bid, ask, volumeMin, volumeMax, volumeStep, canTrade, side, isSending, isUnknown, problem, error, onSelect, onVolumeChange, onConfirm, onCancel }: QuickOrderFormProps) {
  const [volume, setVolume] = useState('0.01');
  const [pendingSide, setPendingSide] = useState<Side | null>(null);
  const volumeId = useId();
  const value = Number(volume);
  const isPositiveVolume = Number.isFinite(value) && value > 0;
  const isQuoted = bid !== undefined && ask !== undefined && Number.isFinite(bid) && Number.isFinite(ask) && bid > 0 && ask >= bid;
  const disabled = !canTrade || !!pendingSide || !!isSending || !!isUnknown;

  const changeVolume = (next: string) => {
    setVolume(next);
    onVolumeChange(Number(next));
  };
  const adjust = (delta: number) => changeVolume(String(roundToStep(Math.min(volumeMax, Math.max(volumeMin, value + delta)), volumeStep)));
  const select = async (next: Side) => {
    setPendingSide(next);
    try {
      await onSelect(next, value);
    } finally {
      setPendingSide(null);
    }
  };

  return (
    <>
      <div className="quick-order-quotes" role="group" aria-label="Order side">
        {(['sell', 'buy'] as const).map((candidate) => (
          <button key={candidate} type="button" className={`quick-order-quote is-${candidate}${(side ?? pendingSide) === candidate ? ' is-selected' : ''}`}
            aria-pressed={side === candidate} aria-busy={pendingSide === candidate}
            disabled={disabled || !isQuoted || !isPositiveVolume} onClick={() => void select(candidate)}>
            {candidate === 'sell' ? 'Sell' : 'Buy'}
          </button>
        ))}
      </div>
      <label className="quick-order-volume-label" htmlFor={volumeId}>Volume</label>
      <div className="quick-order-volume">
        <input id={volumeId} type="number" step={volumeStep} min={volumeMin} max={volumeMax} value={volume}
          disabled={!!pendingSide || !!isSending || !!isUnknown} onChange={(event) => changeVolume(event.target.value)} />
        <span>Lots</span>
        <button type="button" aria-label="Decrease volume" disabled={!!pendingSide || !!isSending || !!isUnknown} onClick={() => adjust(-volumeStep)}>−</button>
        <button type="button" aria-label="Increase volume" disabled={!!pendingSide || !!isSending || !!isUnknown} onClick={() => adjust(volumeStep)}>+</button>
      </div>
      {side && (
        <>
          <p className="planner-hint">Market order. Optionally drag TP or SL on the chart.</p>
          <button type="button" className={`quick-order-confirm is-${side}`} disabled={disabled || !isQuoted || !isPositiveVolume || !!problem} onClick={onConfirm}>
            {isSending ? 'Sending…' : `Confirm ${side === 'buy' ? 'Buy' : 'Sell'}${isPositiveVolume ? ` ${formatVolume(value)} lots` : ''}`}
          </button>
          <button type="button" className="quick-order-cancel" disabled={!!isSending} onClick={onCancel}>Cancel</button>
        </>
      )}
      {(error || problem) && <p className="planner-hint is-loss" role="alert">{error ?? problem}</p>}
    </>
  );
}
