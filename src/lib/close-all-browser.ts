import { bulkKinds } from '../../shared/automation';
import { closePosition, session, terminal, trackTrade } from './session';

export const CLOSE_ALL_LABEL = bulkKinds.find((kind) => kind.key === 'closeAll')!.label;
export const CLOSE_SYMBOL_LABEL = bulkKinds.find((kind) => kind.key === 'closeSymbol')!.label;

export async function closeAllBrowserPositions(accountId: string, symbol?: string): Promise<void> {
  if (symbol !== undefined && !symbol.trim()) throw new Error('A symbol is required.');
  const account = session.get().account;
  if (!account || session.get().profileId !== accountId) throw new Error('The active account changed.');
  const isSameAccount = () => {
    const current = session.get();
    return current.profileId === accountId && current.account?.login === account.login && current.account?.server === account.server;
  };

  await trackTrade(symbol === undefined ? CLOSE_ALL_LABEL : `${CLOSE_SYMBOL_LABEL} ${symbol}`, {}, async () => {
    const snapshot = await terminal.request('trade.snapshot', {});
    if (!isSameAccount() || snapshot.account?.login !== account.login || snapshot.account?.server !== account.server) {
      throw new Error('The active account changed before positions could be closed.');
    }
    let closed = 0;
    for (const position of snapshot.positions.filter((item) => symbol === undefined || item.symbol === symbol)) {
      if (!isSameAccount()) throw new Error(`Account changed after ${closed} positions closed. Check remaining positions.`);
      const result = await closePosition(position);
      if (!result.isSuccess) throw new Error(`Close #${position.ticket} failed: ${result.comment}. ${closed} positions closed; check remaining positions and history.`);
      closed++;
    }
    return closed;
  }, () => true, (closed) => `${closed} position${closed === 1 ? '' : 's'} closed`);
}
