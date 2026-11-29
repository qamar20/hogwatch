// Keeps a WebSocket to the HogWatch server open, feeding every message into the store.
import { setConnected, type Store } from './store';

const defaultRetry = (attempt: number) => Math.min(1000 * 2 ** attempt, 5000);

export function connect(
  store: Store,
  opts: { url?: string; WebSocketImpl?: typeof WebSocket; retryMs?: (attempt: number) => number } = {},
): { close(): void } {
  const url = opts.url ?? `ws://${location.host}/ws`;
  const Impl = opts.WebSocketImpl ?? WebSocket;
  const retryMs = opts.retryMs ?? defaultRetry;
  let attempt = 0;
  let stopped = false;
  let socket: WebSocket | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function open(): void {
    socket = new Impl(url);
    socket.onopen = () => {
      attempt = 0;
      setConnected(store, true);
    };
    socket.onmessage = (event: MessageEvent) => {
      try {
        store.apply(JSON.parse(String(event.data)));
      } catch {
        // not a message we understand
      }
    };
    socket.onclose = () => {
      setConnected(store, false);
      if (stopped) return;
      timer = setTimeout(open, retryMs(attempt));
      attempt += 1;
    };
  }

  open();
  return {
    close() {
      stopped = true;
      if (timer) clearTimeout(timer);
      socket?.close();
    },
  };
}
