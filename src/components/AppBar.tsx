import { automationStore, runBulkTrades } from '../lib/automation';
import { journalingStore } from '../lib/journaling';
import { connectProfile } from '../lib/accounts';
import { CLOSE_ALL_LABEL, CLOSE_SYMBOL_LABEL, closeAllBrowserPositions } from '../lib/close-all-browser';
import { openContextMenu } from '../lib/context-menu';
import { formatMoney } from '../lib/format';
import { log, session, signInName } from '../lib/session';
import { useStore } from '../lib/store';
import { activeChart, openDialog, pages, workspace, type Page } from '../lib/workspace';
import { chooseMode, interfaceModes, modeOf } from '../lib/backtest/runtime';
import { isWebPreview } from '../lib/web-preview';
import { MenuBar } from './MenuBar';
import { Toolbar } from './Toolbar';
import { hintProps } from './ui/Hint';
import { Icon } from './ui/Icon';

function useBadges(): Partial<Record<Page, number>> {
  const copier = useStore(automationStore, (state) => {
    const accounts = new Set(state.copier.configs.filter((config) => config.status !== 'disabled').flatMap((config) => [config.masterId, ...config.followers.map((follower) => follower.accountId)]));
    return state.copier.links.filter((link) => link.state === 'failed' && accounts.has(link.accountId)).length + state.copier.protections.filter((item) => item.trippedAt).length;
  });
  const signals = useStore(automationStore, (state) => {
    const webhooks = state.webhooks;
    if (!webhooks?.settings.isEnabled) return 0;
    const accounts = new Set(webhooks.settings.sources.filter((source) => source.isEnabled).map((source) => source.accountId));
    return (webhooks.status.error ? 1 : 0) + state.copier.links.filter((link) => link.state === 'failed' && accounts.has(link.accountId)).length;
  });
  const automation = useStore(automationStore, (state) => state.manager.guardStates.filter((item) => item.trippedAt).length);
  const journaling = useStore(journalingStore, (state) => state.view?.isReconnectNeeded ? 1 : 0);
  return { copier, signals, automation, journaling };
}

function WorkspaceTabs() {
  const page = useStore(workspace, (state) => state.page);
  const badges = useBadges();
  return (
    <div className="app-bar-tabs" role="tablist" aria-label="Workspaces">
      {pages.filter((item) => !isWebPreview || item.key === 'trading').map((item) => (
        <button key={item.key} type="button" role="tab" aria-selected={page === item.key} className={page === item.key ? 'is-active' : ''} title={`${item.label} (${item.shortcut})`} onClick={() => workspace.set({ page: item.key })}>
          {item.label}
          {!!badges[item.key] && <span className="tab-badge" aria-label={`${badges[item.key]} problems`}>{badges[item.key]}</span>}
        </button>
      ))}
    </div>
  );
}

interface BackgroundActivityProps {
  isAnalysis: boolean;
}

// What keeps running out of sight: always the copiers and signals, and in analysis mode, where the
// toolbox is hidden, the open positions too.
function BackgroundActivity({ isAnalysis }: BackgroundActivityProps) {
  const activeCopiers = useStore(automationStore, (state) => state.copier.configs.filter((config) => config.status === 'enabled').length);
  const isSignalsRunning = useStore(automationStore, (state) => !!state.webhooks?.status.isRunning && !state.webhooks.settings.isPaused);
  const positionCount = useStore(session, (state) => state.positions.length);
  const parts = [
    activeCopiers > 0 && `${activeCopiers} copier${activeCopiers === 1 ? '' : 's'}`,
    isSignalsRunning && 'Signals on',
    isAnalysis && positionCount > 0 && `${positionCount} open position${positionCount === 1 ? '' : 's'}`,
  ].filter(Boolean);
  if (!parts.length) return null;
  return <span className="status-dot is-good app-bar-activity" title="Running in the background">{parts.join(' · ')}</span>;
}

function RunningProfit() {
  const positions = useStore(session, (state) => state.positions);
  const account = useStore(session, (state) => state.account);
  const total = positions.reduce((sum, position) => sum + position.profit + position.swap, 0);
  const tone = total > 0 ? 'is-profit' : total < 0 ? 'is-loss' : '';
  const value = account && Number.isFinite(total) ? `${total > 0 ? '+' : ''}${formatMoney(total)} ${account.currency}` : '—';
  return (
    <span className="app-bar-profit" title="Live account open position profit including swap" aria-label={`Live account P/L: ${value}`}>
      <b className={tone}>{value}</b>
    </span>
  );
}

function CloseChartPositions() {
  const symbol = useStore(workspace, (state) => activeChart(state)?.symbol);
  const canTrade = useStore(workspace, (state) => state.page === 'trading' && !state.isAnalysisMode && !state.isBacktestMode);
  const account = useStore(session, (state) => state.account);
  const profileId = useStore(session, (state) => state.profileId);
  const isSigningIn = useStore(session, (state) => state.signIn?.state === 'signing-in');
  const hasPositions = useStore(session, (state) => !!symbol && state.positions.some((position) => position.symbol === symbol));
  const hasPending = useStore(session, (state) => state.pendingTrades.some((trade) => trade.position !== undefined || trade.label === CLOSE_ALL_LABEL || trade.label.startsWith(CLOSE_SYMBOL_LABEL)));
  const disabled = !canTrade || !symbol || !account || !profileId || isSigningIn || !hasPositions || hasPending;

  const close = async () => {
    if (disabled || !symbol || !account || !profileId) return;
    const current = session.get();
    const state = workspace.get();
    if (state.page !== 'trading' || state.isAnalysisMode || state.isBacktestMode || activeChart(state)?.symbol !== symbol ||
      current.profileId !== profileId || current.account?.login !== account.login || current.account?.server !== account.server || current.signIn?.state === 'signing-in' ||
      !current.positions.some((position) => position.symbol === symbol) ||
      current.pendingTrades.some((trade) => trade.position !== undefined || trade.label === CLOSE_ALL_LABEL || trade.label.startsWith(CLOSE_SYMBOL_LABEL))) {
      log(`Close ${symbol} positions cancelled: the chart, account or positions changed, or another close is pending.`, 'Trades');
      return;
    }
    try {
      if (isWebPreview) {
        await closeAllBrowserPositions(profileId, symbol);
      } else {
        const outcomes = await runBulkTrades(`${CLOSE_SYMBOL_LABEL} ${symbol}`, { kind: 'closeSymbol', symbol, accountId: profileId });
        const failed = outcomes.filter((outcome) => !outcome.result.isSuccess);
        if (failed.length) log(`Close ${symbol}: ${failed.length} of ${outcomes.length} failed: ${failed[0].result.comment}`, 'Trades');
      }
    } catch (error) {
      log(`Close ${symbol} positions failed: ${(error as Error).message}`, 'Trades');
    }
  };

  return (
    <button type="button" className="app-bar-close-positions" disabled={disabled}
      aria-label={symbol ? `Close all ${symbol} positions` : 'Close active chart positions'}
      title={canTrade && symbol ? `Close all open ${symbol} positions on the active account without confirmation` : 'Available for the active chart in Trade mode'}
      onClick={() => void close()}>
      <span aria-hidden="true">×</span>
    </button>
  );
}

// Trade, Analysis and Backtest, in the order `interfaceModes` declares them.
function ModeSwitch() {
  const mode = useStore(workspace, modeOf);
  return (
    <div className="mode-switch" role="radiogroup" aria-label="Mode">
      {interfaceModes.filter((candidate) => !isWebPreview || candidate.key === 'trade').map((candidate) => (
        <button key={candidate.key} type="button" role="radio" aria-checked={candidate.key === mode} aria-label={candidate.label} className={candidate.key === mode ? `is-active is-${candidate.key}` : ''} onClick={() => chooseMode(candidate.key)} {...hintProps({ title: candidate.label, shortcut: candidate.key === 'backtest' ? undefined : 'Ctrl+Shift+A', description: candidate.description })}>
          <Icon name={candidate.icon} size={14} />
          <span className="mode-switch-label">{candidate.label}</span>
        </button>
      ))}
    </div>
  );
}

function AccountChip() {
  const signIn = useStore(session, (state) => state.signIn);
  const account = useStore(session, (state) => state.account);
  const profiles = useStore(session, (state) => state.accounts);
  const profileId = useStore(session, (state) => state.profileId);
  const profile = profiles.find((item) => item.id === profileId);
  if (signIn?.state === 'signing-in') {
    return (
      <span className="account-chip is-signing-in" role="status" aria-busy title={`Signing in to ${signInName(signIn)}…`}>
        <span className="spinner" aria-hidden />
        <span className="account-chip-name">Signing in to {signIn.label || signIn.login}…</span>
      </span>
    );
  }
  if (!account) {
    const failure = signIn?.state === 'failed' ? `Sign-in to ${signInName(signIn)} failed: ${signIn.error ?? 'unknown error'}` : undefined;
    return <button type="button" className="account-chip" title={failure} onClick={() => openDialog({ kind: 'login', ...(signIn?.id ? { profileId: signIn.id } : {}) })}>Log in</button>;
  }
  const switcher = (event: React.MouseEvent) => openContextMenu(event, [
    ...profiles.map((item) => ({ label: `${item.label || item.login} · ${item.server}`, isChecked: item.id === profileId, action: () => { if (item.id !== profileId) void connectProfile(item); } })),
    { label: '', isSeparator: true },
    { label: 'Login to Trade Account...', action: () => openDialog({ kind: 'login' }) },
    { label: 'Manage Accounts...', action: () => openDialog({ kind: 'accounts' }) },
  ]);
  return (
    <button type="button" className="account-chip" title={`${account.login} · ${account.server} · ${account.company}`} onClick={switcher} onContextMenu={switcher}>
      <span className="account-chip-name">{profile?.label || account.login}</span>
      <b className={`account-chip-mode is-${account.tradeMode}`}>{account.tradeMode}</b>
      <Icon name="chevron" size={12} />
    </button>
  );
}

export function AppBar() {
  const isAnalysis = useStore(workspace, (state) => state.isAnalysisMode);
  const page = useStore(workspace, (state) => state.page);
  const isTrading = isAnalysis || page === 'trading';
  const workspaceControls = (
    <>
      {!isAnalysis && <WorkspaceTabs />}
      <div className="app-bar-end">
        <BackgroundActivity isAnalysis={isAnalysis} />
        <div className="app-bar-profit-group">
          <RunningProfit />
          <CloseChartPositions />
        </div>
        <ModeSwitch />
        <AccountChip />
      </div>
    </>
  );
  return (
    <>
      <header className="app-bar">
        <MenuBar />
        {isTrading ? <Toolbar /> : workspaceControls}
      </header>
      {isTrading && <div className="app-bar app-bar-secondary">{workspaceControls}</div>}
    </>
  );
}
