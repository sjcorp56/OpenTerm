import { randomBytes, timingSafeEqual } from 'node:crypto';
import http from 'node:http';
import WebSocket, { WebSocketServer } from 'ws';
import { orderTypes, timeframes, type LinkState, type TerminalEvent, type TerminalMethod } from '../shared/protocol';

type Reply = { result?: unknown; error?: { code: number; message: string } };

interface PreviewServices {
  request(method: TerminalMethod, params: unknown, expectedAccount?: string): Promise<Reply>;
  link(): LinkState;
  accountId(): string | null;
}

const noParams = new Set([
  'accounts.list', 'accounts.signIn', 'accounts.storage', 'device.identity',
  'terminal.status', 'account.info', 'symbols.list', 'trade.snapshot', 'feeds.symbols',
]);
const symbolMethods = new Set([
  'symbols.info', 'symbols.quote', 'symbols.valuation', 'book.subscribe', 'book.unsubscribe',
]);
const barMethods = new Set(['rates.get', 'rates.subscribe', 'rates.unsubscribe', 'feeds.bars', 'feeds.subscribe', 'feeds.unsubscribe']);
const events = new Set<TerminalEvent>(['accounts', 'accountChanged', 'signIn', 'status', 'symbols', 'bar', 'feedBar', 'feedQuote', 'book', 'tick', 'trade', 'journal', 'link']);
const cookieName = 'openterm_local_session';
const isLocalOrigin = (origin: string | undefined, host: string | undefined) =>
  (origin === 'http://localhost:3000' || origin === 'http://127.0.0.1:3000') && origin === `http://${host}`;

function validRequest(method: string, value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const params = value as Record<string, unknown>;
  const keys = Object.keys(params);
  const only = (...allowed: string[]) => keys.every((key) => allowed.includes(key));
  const text = (input: unknown) => typeof input === 'string' && input.length > 0 && input.length <= 256;
  const optionalText = (input: unknown, max: number) => input === undefined || typeof input === 'string' && input.length <= max && !input.includes('\0');
  const optionalBoolean = (input: unknown) => input === undefined || typeof input === 'boolean';
  const integer = (input: unknown, min: number, max: number) => typeof input === 'number' && Number.isSafeInteger(input) && input >= min && input <= max;
  const accountId = (input: unknown) => typeof input === 'string' && input.length > 0 && input.length <= 2070 && !input.includes('\0');
  if (method === 'order.check' || method === 'order.send') {
    const actions = ['deal', 'pending', 'sltp', 'modify', 'remove', 'closeBy'];
    const numbers = ['sl', 'tp', 'price', 'volume', 'stoplimit', 'deviation'];
    const tickets = ['order', 'position', 'positionBy', 'expiration'];
    return only('action', 'type', 'symbol', 'comment', ...numbers, ...tickets)
      && typeof params.action === 'string' && actions.includes(params.action)
      && (params.type === undefined || orderTypes.some((type) => type.key === params.type))
      && (params.symbol === undefined || text(params.symbol) && !(params.symbol as string).includes('\0'))
      && optionalText(params.comment, 31)
      && numbers.every((key) => params[key] === undefined || typeof params[key] === 'number' && Number.isFinite(params[key]))
      && tickets.every((key) => params[key] === undefined || integer(params[key], 0, Number.MAX_SAFE_INTEGER));
  }
  if (noParams.has(method)) return keys.length === 0;
  if (method === 'brokers.search') return only('query') && text(params.query) && (params.query as string).length <= 64;
  if (method === 'brokers.resolve') return only('server', 'webUrl') && typeof params.server === 'string' && /^[\w .&()+-]{2,64}$/.test(params.server) && optionalText(params.webUrl, 2048);
  if (method === 'account.login') {
    return only('login', 'password', 'otp', 'server', 'webEndpoint', 'label', 'isPasswordSaved', 'isUniqueClientIdRequested')
      && integer(params.login, 1, Number.MAX_SAFE_INTEGER)
      && typeof params.password === 'string' && params.password.length > 0 && params.password.length <= 32 && !params.password.includes('\0')
      && optionalText(params.otp, 63) && optionalText(params.label, 128)
      && optionalBoolean(params.isPasswordSaved) && optionalBoolean(params.isUniqueClientIdRequested)
      && typeof params.server === 'string' && /^[\w .&()+-]{2,64}$/.test(params.server)
      && typeof params.webEndpoint === 'string' && params.webEndpoint.length <= 2048;
  }
  if (method === 'accounts.remove') return only('id') && accountId(params.id);
  if (method === 'accounts.connect') {
    return only('id', 'password', 'otp', 'isPasswordSaved') && accountId(params.id)
      && (params.password === undefined || typeof params.password === 'string' && params.password.length > 0 && params.password.length <= 32 && !params.password.includes('\0'))
      && optionalText(params.otp, 63) && optionalBoolean(params.isPasswordSaved);
  }
  if (symbolMethods.has(method)) return only('symbol') && text(params.symbol);
  if (method === 'ticks.subscribe') return only('symbols') && Array.isArray(params.symbols) && params.symbols.length <= 256 && params.symbols.every(text);
  if (method === 'history.get') return only('from', 'to') && integer(params.from, 0, Number.MAX_SAFE_INTEGER) && integer(params.to, 0, Number.MAX_SAFE_INTEGER) && Number(params.from) <= Number(params.to);
  if (barMethods.has(method)) {
    if (!text(params.symbol) || !timeframes.some((timeframe) => timeframe.label === params.timeframe)) return false;
    if (method === 'rates.get') return only('symbol', 'timeframe', 'count') && integer(params.count, 1, 20000);
    if (method === 'feeds.bars') return only('symbol', 'timeframe', 'count', 'to') && integer(params.count, 1, 20000) && (params.to === undefined || integer(params.to, 0, Number.MAX_SAFE_INTEGER));
    return only('symbol', 'timeframe');
  }
  return false;
}

export class WebPreviewServer {
  private readonly sessionKey = randomBytes(32).toString('hex');
  private readonly server = http.createServer((request, response) => {
    if (request.url === '/session') {
      if (request.method !== 'POST' || request.headers['sec-fetch-site'] !== 'same-origin' || !isLocalOrigin(request.headers.origin, request.headers.host)) {
        response.writeHead(403, { 'cache-control': 'no-store' }).end();
        return;
      }
      response.writeHead(204, {
        'cache-control': 'no-store',
        'set-cookie': `${cookieName}=${this.sessionKey}; HttpOnly; SameSite=Strict; Path=/web-preview/ws`,
      }).end();
      return;
    }
    response.writeHead(404, { 'content-type': 'text/plain', 'cache-control': 'no-store' });
    response.end('Not found');
  });
  private readonly sockets = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  private client?: WebSocket;
  private readonly submissions = new Map<string, { fingerprint: string; reply: Promise<Reply> }>();
  private readonly uncertain = new Set<string>();
  private tradeInFlight = false;
  private activeFingerprint?: string;

  constructor(private readonly services: PreviewServices) {
    this.server.on('upgrade', (request, socket, head) => {
      const prefix = `${cookieName}=`;
      const cookie = request.headers.cookie?.split(';').map((part) => part.trim()).find((part) => part.startsWith(prefix));
      const given = Buffer.from(cookie?.slice(prefix.length) ?? '');
      const expected = Buffer.from(this.sessionKey);
      if (request.url !== '/ws' || !isLocalOrigin(request.headers.origin, request.headers.host) || given.length !== expected.length || !timingSafeEqual(given, expected) || this.sockets.clients.size >= 8) {
        console.error('Browser preview WebSocket rejected: invalid origin, host, session, path, or connection limit.');
        socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
        return;
      }
      this.sockets.handleUpgrade(request, socket, head, (client) => this.accept(client));
    });
  }

  async start(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(3001, '127.0.0.1', () => {
        this.server.off('error', reject);
        resolve();
      });
    });
    console.log('Browser preview backend is ready. Waiting for Vite at http://localhost:3000.');
  }

  publish(event: TerminalEvent, data: unknown): void {
    if (events.has(event) && this.client?.readyState === WebSocket.OPEN) {
      if (this.client.bufferedAmount > 1024 * 1024) {
        this.client.close(1013, 'Client is too slow');
        return;
      }
      this.client.send(JSON.stringify({ type: 'event', event, data }));
    }
  }

  close(): void {
    this.client?.close();
    this.sockets.close();
    this.server.close();
  }

  private accept(socket: WebSocket): void {
    if (this.client) {
      socket.close(1008, 'Preview already in use');
      return;
    }
    this.client = socket;
    let isAlive = true;
    let inFlight = 0;
    let requests = 0;
    let windowStart = Date.now();
    const verifiedServers = new Map<string, Set<string>>();
    const rememberServer = (server: unknown, endpoint: unknown) => {
      if (typeof server !== 'string' || typeof endpoint !== 'string') return;
      const endpoints = verifiedServers.get(server.toLowerCase()) ?? new Set<string>();
      endpoints.add(endpoint);
      verifiedServers.set(server.toLowerCase(), endpoints);
    };
    const heartbeat = setInterval(() => {
      if (socket.readyState !== WebSocket.OPEN) return;
      if (!isAlive) {
        socket.terminate();
        return;
      }
      isAlive = false;
      socket.ping();
    }, 15000);
    heartbeat.unref();
    socket.on('pong', () => { isAlive = true; });
    socket.on('close', () => {
      clearInterval(heartbeat);
      if (this.client === socket) {
        if (this.activeFingerprint) this.uncertain.add(this.activeFingerprint);
        this.client = undefined;
      }
    });
    socket.on('error', (error) => console.error(`Browser preview socket error: ${error.message}`));
    socket.send(JSON.stringify({ type: 'ready', link: this.services.link() }));
    void this.services.request('accounts.list', {}).then((reply) => {
      if (reply.error) {
        console.error(`Browser preview accounts unavailable: ${reply.error.message}`);
      } else if (this.client === socket && socket.readyState === WebSocket.OPEN) {
        if (Array.isArray(reply.result)) {
          for (const profile of reply.result) {
            if (profile && typeof profile === 'object' && profile.platform === 'mt5') rememberServer(profile.server, profile.webEndpoint);
          }
        }
        socket.send(JSON.stringify({ type: 'event', event: 'accounts', data: reply.result }));
      }
    }).catch((error: unknown) => console.error(`Browser preview accounts unavailable: ${error instanceof Error ? error.message : String(error)}`));
    socket.on('message', (raw, isBinary) => {
      if (isBinary) return socket.close(1003, 'Text messages only');
      let message: unknown;
      try { message = JSON.parse(raw.toString()); }
      catch { return socket.close(1007, 'Invalid JSON'); }
      if (!message || typeof message !== 'object' || Array.isArray(message)) return socket.close(1008, 'Invalid request');
      const input = message as Record<string, unknown>;
      if (Date.now() - windowStart >= 10000) { requests = 0; windowStart = Date.now(); }
      if (++requests > 500 || inFlight >= 64) return socket.close(1008, 'Request limit exceeded');
      if (input.type !== 'request' || typeof input.id !== 'number' || !Number.isSafeInteger(input.id) || typeof input.method !== 'string') {
        return socket.close(1008, 'Invalid request');
      }
      const id = input.id;
      if (input.method === 'terminal.link' && input.params && typeof input.params === 'object' && !Array.isArray(input.params) && Object.keys(input.params).length === 0) {
        socket.send(JSON.stringify({ type: 'reply', id, result: this.services.link() }));
        return;
      }
      if (!validRequest(input.method, input.params)) {
        socket.send(JSON.stringify({ type: 'reply', id, error: 'Request is unavailable or invalid in browser preview.' }));
        return;
      }
      if (input.method === 'account.login') {
        const params = input.params as { server: string; webEndpoint: string };
        if (!verifiedServers.get(params.server.toLowerCase())?.has(params.webEndpoint)) {
          socket.send(JSON.stringify({ type: 'reply', id, error: 'This broker address is not verified for browser login. Use a known broker terminal or a previously saved account.' }));
          return;
        }
      }
      inFlight++;
      const request = input.method === 'order.send'
        ? this.submitOrder(input.submissionId, input.params, input.accountId)
        : this.services.request(input.method as TerminalMethod, input.params);
      void request.then((reply) => {
        const markUncertain = () => {
          if (input.method !== 'order.send' || typeof input.submissionId !== 'string') return;
          const submission = this.submissions.get(input.submissionId);
          if (submission) this.uncertain.add(submission.fingerprint);
        };
        if (socket.readyState !== WebSocket.OPEN) {
          markUncertain();
          return;
        }
        if (input.method === 'brokers.resolve' && reply.result && typeof reply.result === 'object') {
          const resolved = reply.result as { source?: unknown; server?: unknown; webEndpoint?: unknown };
          if (resolved.source === 'known' || resolved.source === 'saved') {
            rememberServer(resolved.server, resolved.webEndpoint);
          } else {
            socket.send(JSON.stringify({ type: 'reply', id, error: 'Unverified broker addresses are not supported for browser login yet.' }));
            return;
          }
        }
        socket.send(JSON.stringify(reply.error
          ? { type: 'reply', id, error: reply.error.message }
          : { type: 'reply', id, result: reply.result }), (error) => { if (error) markUncertain(); });
      }).catch((error: unknown) => {
        if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'reply', id, error: error instanceof Error ? error.message : 'Backend request failed' }));
      }).finally(() => { inFlight--; });
    });
  }

  private submitOrder(submissionId: unknown, params: unknown, accountId: unknown): Promise<Reply> {
    const failure = (message: string): Reply => ({ error: { code: 0, message } });
    if (typeof accountId !== 'string' || !accountId || accountId !== this.services.accountId()) {
      return Promise.resolve(failure('The active account changed. Check the account before submitting.'));
    }
    if (typeof submissionId !== 'string' || !/^[0-9a-f-]{36}$/i.test(submissionId)) {
      return Promise.resolve(failure('Invalid order submission identifier.'));
    }
    const values = params as Record<string, unknown>;
    const fingerprint = JSON.stringify([accountId, Object.keys(values).sort().map((key) => [key, values[key]])]);
    const previous = this.submissions.get(submissionId);
    if (previous) return previous.fingerprint === fingerprint ? previous.reply : Promise.resolve(failure('Order submission identifier was already used.'));
    if (this.uncertain.has(fingerprint)) return Promise.resolve(failure('A matching order has an unknown outcome. Reconcile positions and history before restarting the preview and submitting it again.'));
    if (this.tradeInFlight) return Promise.resolve(failure('Another trade request is still in progress.'));
    if (this.submissions.size >= 10000) return Promise.resolve(failure('Order submission limit reached. Reconcile orders and restart the preview.'));
    this.tradeInFlight = true;
    this.activeFingerprint = fingerprint;
    const timer = setTimeout(() => this.uncertain.add(fingerprint), 110000);
    timer.unref();
    const reply = Promise.resolve().then(() => this.services.request('order.send', params, accountId)).catch((error: unknown) =>
      failure(`Order outcome may be unknown. Check broker positions and history: ${error instanceof Error ? error.message : String(error)}`))
      .then((result) => {
        if (result.error && /outcome (is |may be )?unknown/i.test(result.error.message)) this.uncertain.add(fingerprint);
        return result;
      }).finally(() => {
        clearTimeout(timer);
        this.tradeInFlight = false;
        this.activeFingerprint = undefined;
      });
    this.submissions.set(submissionId, { fingerprint, reply });
    return reply;
  }
}
