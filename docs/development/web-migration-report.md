# Local web migration report

Status: an experimental browser bridge is in progress. Start it with
`npm run dev:web-preview` and open `http://localhost:3000`. The browser starts a
local session automatically. Manual demo and live trading has been enabled in code but has not been verified.
The browser mode still uses Electron in the background.

## Existing architecture

- `src/` is already a React and TypeScript renderer served by Vite. Its shared
  terminal, automation, journaling, updates and sync APIs come from
  `electron/preload.ts`; the corresponding handlers and service composition live
  in `electron/main.ts`.
- `electron/mt5-web-*` implements the MT5 web protocol, market data, history,
  orders and reconnection. `Mt5WebLink`, `UiLink`, `SessionPool` and
  `AutomationHost` are important for account switching and trade safeguards.
- `electron/browser-network.ts` uses an Electron browser session for broker
  cookies, WebSockets and interactive bot checks. A Node WebSocket transport
  exists, but broker compatibility without that browser session is unverified.
- `electron/accounts.ts` uses Electron safe storage; `settings.ts`,
  `legacy-migration.ts`, `tradingview.ts`, `app-zoom.ts` and `window-bounds.ts`
  also depend on Electron. The main process handles windows, menus, dialogs,
  file access, updates, sync and operating-system integration.
- `packages/meridian-charts` supplies the existing charts, indicators, drawings
  and trade overlays. Risk tickets and previews use the shared risk planner and
  the backend trade manager, including broker valuations and volume limits.
- Account and trading state are maintained in `src/lib/session.ts`. Market data,
  charts, order tickets, positions, history and account management already have
  renderer implementations.

## Migration plan

1. Establish a reproducible baseline: inspect the worktree and run the existing
   typecheck and tests. Preserve the desktop entry points and existing trade logic.
2. Refactor IPC handlers into shared main-process functions. In a separate web
   mode, keep the Electron process and existing MT5 services running without
   creating the main desktop window. Retain the broker relay windows where needed.
3. Add a loopback-only HTTP and WebSocket bridge and a renderer compatibility
   adapter implementing the existing preload contracts. Authenticate browser
   sessions, validate hosts, origins and inputs, and enforce request limits.
   Avoid a generic unauthenticated RPC endpoint and keep broker secrets in the
   backend. Ensure ambiguous trade outcomes are never automatically retried.
4. Preserve the current React interface and Meridian charts. Adapt Electron-only
   dialogs, sync source callbacks and native window operations explicitly; do not
   silently claim parity where no browser replacement is available.
5. Add a single development command serving the existing frontend at
   `http://localhost:3000` and starting the backend. Document setup and remaining
   Electron dependencies without changing the existing desktop workflow.
6. Test request authorization, event delivery, reconnects and existing trade and
   risk behavior without submitting real orders. Verify browser startup and
   refresh. Broker connectivity and demo trading require separate verification.

## Verification and limitations

- The five main-process request handlers have been separated from their IPC
  listeners. A loopback WebSocket bridge forwards a restricted set of
  requests and terminal events to the existing service. MT5 credentials entered
  in the browser pass to the backend without being saved in browser local storage.
- Login is limited to broker addresses that the browser has resolved or that are
  already saved for an account. Unverified addresses remain subject to explicit
  approval in the login dialog. The user
  reported connecting and receiving market data; independent verification is pending.
- Trading Accounts supports listing, adding, connecting, editing and forgetting
  MT5 profiles through the existing account handlers. Forgetting the active
  profile disconnects it and removes its saved password; browser forget is unverified.
- Manual MT5 orders support demo and live accounts. The bottom-center quick-order
  panel previews Buy and Sell with editable volume, draggable SL and TP, estimated outcomes in
  account currency, and explicit Confirm and Cancel buttons. Other order entry and
  existing position edits are unchanged. Live orders use real funds. The
  bridge validates request shape, prevents concurrent submissions, keeps submission
  identifiers for the lifetime of the backend, and does not retry unknown outcomes.
  Following a disconnect or unknown outcome, reconcile positions and history before
  restarting and retrying. These protections do not survive a backend restart.
- Automation requests and risk tickets remain unavailable. The Toolbox's close-all button uses
  sequential manual close requests and stops on the first failure. Saved automatic position
  rules, guard close-all actions, copier, signals and sync are paused in preview mode.
  Existing saved guard admission checks still apply to manual orders. A saved MT5
  password may be used for automatic login through the existing OS-backed storage.
  No mock prices are supplied.
- The loopback bridge issues a session cookie to the same-origin browser, trusts
  local processes, allows one browser connection and does not yet restore
  chart subscriptions after a connection loss.
- Automated tests and startup have not been run: PowerShell was blocked by system
  policy, command access was subsequently denied, and VS Code reports no test
  controller.
- Demo-account status and manual order, modification and close operations have not
  been confirmed or exercised.
- Broker bot-check handling, account secret storage, native dialogs, sync and
  desktop-only features remain Electron-dependent. A web bridge must not expose
  saved secrets or bypass existing trade gates.
