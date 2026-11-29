// HogWatch server: hook ingest, raw log, live state, WebSocket push, agent detail.
import { readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { openEventLog } from './eventLog';
import { createState, reduce } from './reducer';
import type { Agent, EngineState, HookPayload, ServerMessage } from './types';
import { toWireSession } from './wire';

const BODY_CAP = 25 * 1024 * 1024;
const DEFAULT_CLIENT_DIR = join(dirname(fileURLToPath(import.meta.url)), '../../client/dist');
const CONTENT_TYPES: Record<string, string> = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
};
const NOT_BUILT =
  '<!doctype html><meta charset="utf-8"><title>HogWatch</title>' +
  '<p style="font-family:system-ui;margin:3rem">HogWatch client not built. Run: npm run build</p>';

export async function startServer(
  opts: { port?: number; host?: string; logDir?: string; debounceMs?: number; clientDir?: string } = {},
): Promise<{ port: number; url: string; close(): Promise<void>; getState(): EngineState }> {
  const host = opts.host ?? '127.0.0.1';
  const debounceMs = opts.debounceMs ?? 50;
  const log = openEventLog({ dir: opts.logDir });
  const clientDir = resolve(opts.clientDir ?? DEFAULT_CLIENT_DIR);
  const assetsDir = join(clientDir, 'assets');

  // Rebuild from the saved log so a restart mid-session keeps its agents.
  let state = createState();
  let seq = 0;
  for (const event of log.readAll()) {
    try {
      state = reduce(state, event);
    } catch {
      // One bad event must not stop the rest from loading.
    }
    seq = Math.max(seq, event.seq);
  }
  const dirty = new Set<string>();
  let timer: NodeJS.Timeout | undefined;

  const http = createServer((req, res) => {
    try {
      route(req, res);
    } catch {
      if (!res.headersSent) res.writeHead(500).end();
    }
  });
  http.on('clientError', (_err, socket) => socket.destroy());

  // Filled in once the port is known. Web pages in the user's browser can reach 127.0.0.1,
  // so only requests addressed to this server (Host) and not sent by a page (Origin) count.
  const allowedHosts = new Set<string>();
  const allowedOrigins = new Set<string>();
  const hostOk = (req: IncomingMessage) => allowedHosts.has(req.headers.host ?? '');

  const wss = new WebSocketServer({
    server: http,
    path: '/ws',
    verifyClient: (info, done) =>
      hostOk(info.req) && (!info.origin || allowedOrigins.has(info.origin)) ? done(true) : done(false, 403),
  });
  wss.on('error', () => {});
  wss.on('connection', (ws) => {
    ws.on('error', () => {});
    const sessions = Object.values(state.sessions)
      .sort((a, b) => b.lastEventAt - a.lastEventAt)
      .map(toWireSession);
    send(ws, { type: 'snapshot', sessions });
  });

  function send(ws: WebSocket, message: ServerMessage | string): void {
    if (ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(typeof message === 'string' ? message : JSON.stringify(message), () => {});
    } catch {
      // A socket closing mid-broadcast must not affect the others.
    }
  }

  function flush(): void {
    timer = undefined;
    for (const id of dirty) {
      const session = state.sessions[id];
      if (!session) continue;
      const message = JSON.stringify({ type: 'session', session: toWireSession(session) } satisfies ServerMessage);
      for (const ws of wss.clients) send(ws, message);
    }
    dirty.clear();
  }

  function accept(body: Buffer): void {
    let payload: unknown;
    try {
      payload = JSON.parse(body.toString('utf8'));
    } catch {
      return;
    }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return;
    const p = payload as Partial<HookPayload>;
    if (typeof p.session_id !== 'string' || typeof p.hook_event_name !== 'string') return;

    seq += 1;
    const event = { seq, receivedAt: Date.now(), payload: p as HookPayload };
    log.append(event);
    const next = reduce(state, event);
    if (next === state) return;
    state = next;
    dirty.add(p.session_id);
    timer ??= setTimeout(flush, debounceMs);
  }

  function route(req: IncomingMessage, res: ServerResponse): void {
    const path = (req.url ?? '/').split('?')[0];

    if (req.method === 'POST' && path === '/events') {
      const chunks: Buffer[] = [];
      let size = 0;
      let overflow = false;
      req.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > BODY_CAP) {
          overflow = true;
          chunks.length = 0;
        } else if (!overflow) chunks.push(chunk);
      });
      const trusted = hostOk(req) && !req.headers.origin;
      req.on('end', () => {
        res.writeHead(204).end();
        if (overflow || !trusted) return;
        try {
          accept(Buffer.concat(chunks));
        } catch {
          // One bad event must never take the server down.
        }
      });
      req.on('error', () => {
        if (!res.headersSent) res.writeHead(204).end();
      });
      return;
    }

    if (req.method === 'GET' && (path === '/' || path.startsWith('/assets/'))) {
      if (!hostOk(req)) {
        res.writeHead(403).end();
        return;
      }
      serveStatic(path, res);
      return;
    }

    const agentMatch = req.method === 'GET' ? /^\/api\/agents\/([^/]+)$/.exec(path) : null;
    if (agentMatch) {
      if (!hostOk(req)) {
        res.writeHead(403).end();
        return;
      }
      const agent = findAgentById(decodeURIComponent(agentMatch[1]));
      if (!agent) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(agent));
      return;
    }

    res.writeHead(404).end();
  }

  function serveStatic(path: string, res: ServerResponse): void {
    if (path === '/') {
      let html: Buffer | string = NOT_BUILT;
      try {
        html = readFileSync(join(clientDir, 'index.html'));
      } catch {
        // not built yet
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' }).end(html);
      return;
    }
    let name: string;
    try {
      name = decodeURIComponent(path.slice('/assets/'.length));
    } catch {
      res.writeHead(404).end();
      return;
    }
    const file = resolve(assetsDir, name);
    const inside = name && !/[/\\]/.test(name) && !name.startsWith('.') && file.startsWith(assetsDir + sep);
    if (!inside) {
      res.writeHead(404).end();
      return;
    }
    try {
      if (!statSync(file).isFile()) throw new Error('not a file');
      const body = readFileSync(file);
      res
        .writeHead(200, {
          'Content-Type': CONTENT_TYPES[extname(file)] ?? 'application/octet-stream',
          'Cache-Control': 'no-cache',
        })
        .end(body);
    } catch {
      res.writeHead(404).end();
    }
  }

  function findAgentById(id: string): Agent | undefined {
    for (const session of Object.values(state.sessions)) {
      if (session.foreman.id === id) return session.foreman;
      const worker = session.workers.find((w) => w.id === id);
      if (worker) return worker;
    }
    return undefined;
  }

  await new Promise<void>((resolve, reject) => {
    http.once('error', reject);
    http.listen(opts.port ?? Number(process.env.HOGWATCH_PORT || 4711), host, () => {
      http.off('error', reject);
      resolve();
    });
  });
  const port = (http.address() as AddressInfo).port;
  for (const name of [host, 'localhost', '127.0.0.1']) {
    allowedHosts.add(`${name}:${port}`);
    allowedOrigins.add(`http://${name}:${port}`);
  }

  return {
    port,
    url: `http://${host}:${port}`,
    getState: () => state,
    close: () =>
      new Promise<void>((resolve) => {
        if (timer) clearTimeout(timer);
        for (const ws of wss.clients) ws.terminate();
        wss.close();
        http.closeAllConnections();
        http.close(() => resolve());
      }),
  };
}
