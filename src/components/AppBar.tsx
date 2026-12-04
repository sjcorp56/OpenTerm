import { connectProfile } from '../lib/accounts';
import { openContextMenu } from '../lib/context-menu';
import { session, signInName } from '../lib/session';
import { useStore } from '../lib/store';
import { openDialog, pages, workspace } from '../lib/workspace';
import { MenuBar } from './MenuBar';
import { Icon } from './ui/Icon';

function WorkspaceTabs() {
  const page = useStore(workspace, (state) => state.page);
  return (
    <div className="app-bar-tabs" role="tablist" aria-label="Workspaces">
      {pages.map((item) => (
        <button key={item.key} type="button" role="tab" aria-selected={page === item.key} className={page === item.key ? 'is-active' : ''} title={`${item.label} (${item.shortcut})`} onClick={() => workspace.set({ page: item.key })}>
          {item.label}
        </button>
      ))}
    </div>
  );
}

interface BackgroundActivityProps {
  isAnalysis: boolean;
}

// In analysis mode the toolbox is hidden, but positions remain open.
function BackgroundActivity({ isAnalysis }: BackgroundActivityProps) {
  const positionCount = useStore(session, (state) => state.positions.length);
  const parts = [
    isAnalysis && positionCount > 0 && `${positionCount} open position${positionCount === 1 ? '' : 's'}`,
  ].filter(Boolean);
  if (!parts.length) return null;
  return <span className="status-dot is-good app-bar-activity" title="Running in the background">{parts.join(' · ')}</span>;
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

// One row for the whole application: menus, the workspace being shown and the account.
// Analysis mode only ever shows the chart workspace, so its tabs give way there.
export function AppBar() {
  const isAnalysis = useStore(workspace, (state) => state.isAnalysisMode);
  return (
    <header className="app-bar">
      <MenuBar />
      {!isAnalysis && <WorkspaceTabs />}
      <div className="app-bar-end">
        <BackgroundActivity isAnalysis={isAnalysis} />
        <AccountChip />
      </div>
    </header>
  );
}
