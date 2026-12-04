import type { TerminalApi, TerminalEvent, TerminalEvents } from '../../shared/protocol';

const isWebPreview = import.meta.env.VITE_OPENTERM_WEB_PREVIEW === '1';

if (isWebPreview) {
  const unavailable = async (): Promise<never> => {
    throw new Error('Unavailable in the browser preview.');
  };
  const noEvents = () => () => {};
  const listeners = new Map<TerminalEvent, Set<(data: never) => void>>();
  const pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void; timer: number; isTrade: boolean }>();
  let socket: WebSocket;
  let nextId = 0;
  let accountId: string | null = null;
  let ready: Promise<void>;

  const emit = (event: TerminalEvent, data: unknown) => {
    if (event === 'accountChanged') accountId = (data as TerminalEvents['accountChanged']).id;
    if (event === 'accounts') accountId = (data as TerminalEvents['accounts']).find((profile) => profile.isActive)?.id ?? null;
    for (const listener of listeners.get(event) ?? []) listener(data as never);
  };
  const on: TerminalApi['on'] = (event, listener) => {
    const set = listeners.get(event) ?? new Set<(data: never) => void>();
    set.add(listener as (data: never) => void);
    listeners.set(event, set);
    return () => { set.delete(listener as (data: never) => void); };
  };

  function connect(): void {
    ready = fetch('/web-preview/session', { method: 'POST' }).catch(() => {
      window.setTimeout(connect, 2000);
      throw new Error('Local trading backend is unavailable. Retrying…');
    }).then((response) => {
      if (!response.ok) {
        if (response.status >= 500) window.setTimeout(connect, 2000);
        throw new Error(`Local trading session could not start (HTTP ${response.status}).`);
      }
    }).catch((error: Error) => {
      emit('link', { url: '', state: 'closed', error: error.message });
      throw error;
    }).then(() => new Promise<void>((resolve, reject) => {
      let isReady = false;
      socket = new WebSocket(`ws://${window.location.host}/web-preview/ws`);
      socket.addEventListener('message', (message) => {
        let value: unknown;
        try { value = JSON.parse(String(message.data)); }
        catch { socket.close(1007, 'Invalid server message'); return; }
        if (!value || typeof value !== 'object' || Array.isArray(value)) return;
        const reply = value as Record<string, unknown>;
        if (reply.type === 'ready') {
          isReady = true;
          resolve();
          emit('link', reply.link as TerminalEvents['link']);
        } else if (reply.type === 'event' && typeof reply.event === 'string') {
          emit(reply.event as TerminalEvent, reply.data);
        } else if (reply.type === 'reply' && typeof reply.id === 'number') {
          const item = pending.get(reply.id);
          if (!item) return;
          pending.delete(reply.id);
          clearTimeout(item.timer);
          if (typeof reply.error === 'string') item.reject(new Error(reply.error));
          else item.resolve(reply.result);
        }
      });
      socket.addEventListener('close', (event) => {
        const reason = event.reason || 'Browser preview backend disconnected.';
        accountId = null;
        if (!isReady) reject(new Error(reason));
        for (const item of pending.values()) {
          clearTimeout(item.timer);
          item.reject(new Error(item.isTrade ? `Order outcome may be unknown. Check broker positions and history before trying again. ${reason}` : reason));
        }
        pending.clear();
        emit('link', { url: '', state: 'closed', error: reason });
        if (event.code !== 1008 || reason === 'Preview already in use') {
          window.setTimeout(connect, 2000);
        }
      });
      socket.addEventListener('error', () => console.error('Browser preview backend connection failed.'));
    }));
    void ready.catch(() => {});
  }

  function request<T>(method: string, params: unknown): Promise<T> {
    const orderAccount = method === 'order.send' ? accountId : null;
    if (method === 'order.send' && !orderAccount) return Promise.reject(new Error('No active account is available for this order.'));
    return ready.then(() => new Promise<T>((resolve, reject) => {
      if (socket.readyState !== WebSocket.OPEN) {
        reject(new Error('Browser preview backend is disconnected.'));
        return;
      }
      const id = ++nextId;
      const timer = window.setTimeout(() => {
        pending.delete(id);
        reject(new Error(method === 'order.send' ? 'Order outcome may be unknown. Check broker positions and history before trying again.' : 'Browser preview backend request timed out.'));
      }, method === 'order.send' ? 120000 : 30000);
      pending.set(id, { resolve: (value) => resolve(value as T), reject, timer, isTrade: method === 'order.send' });
      socket.send(JSON.stringify({ type: 'request', id, method, params, ...(method === 'order.send' ? { submissionId: crypto.randomUUID(), accountId: orderAccount } : {}) }));
    }));
  }

  connect();
  window.terminal = {
    request: (method, params) => request(method, params),
    on,
    link: () => request('terminal.link', {}),
    settings: unavailable,
    saveSettings: unavailable,
    zoom: unavailable,
    platform: 'web',
  };
  window.automation = { request: unavailable, on: noEvents };
  window.journaling = { request: unavailable, on: noEvents };
  window.updates = { request: unavailable, on: noEvents };
  window.sync = {
    request: unavailable,
    on: noEvents,
    serve: () => console.warn('Sync is unavailable in browser preview.'),
    changed: () => console.warn('Sync is unavailable in browser preview.'),
  };
}

export { isWebPreview };
