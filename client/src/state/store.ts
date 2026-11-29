// Client-side copy of the server's sessions, fed by the WebSocket.
import type { ServerMessage, WireSession } from '../../../server/src/types';

export interface ClientState {
  sessions: WireSession[];
  selectedId: string | null;
  selectedAgentId: string | null;
  /** Where the inspector opens for the selected agent; 'report' scrolls to the final report. */
  inspectorFocus: 'report' | null;
  connected: boolean;
}

export interface Store {
  getState(): ClientState;
  apply(message: ServerMessage): void;
  select(sessionId: string): void;
  selectAgent(agentId: string | null, focus?: 'report'): void;
  subscribe(listener: () => void): () => void;
}

const listenersOf = new WeakMap<Store, { set(next: Partial<ClientState>): void }>();

export function createStore(): Store {
  let state: ClientState = { sessions: [], selectedId: null, selectedAgentId: null, inspectorFocus: null, connected: false };
  let picked: string | null = null; // set once the user chooses a session
  const listeners = new Set<() => void>();

  function set(next: Partial<ClientState>): void {
    const before = state.selectedId;
    state = { ...state, ...next };
    if (next.sessions) {
      const sessions = [...next.sessions].sort((a, b) => b.lastEventAt - a.lastEventAt);
      const keep = picked && sessions.some((s) => s.id === picked) ? picked : null;
      if (!keep) picked = null;
      state = { ...state, sessions, selectedId: keep ?? sessions[0]?.id ?? null };
    }
    // The selected agent belongs to the selected session: clear it when either goes away.
    if (state.selectedAgentId !== null) {
      const session = state.sessions.find((s) => s.id === state.selectedId);
      const agentId = state.selectedAgentId;
      const exists = session && (session.foreman?.id === agentId || session.workers?.some((w) => w.id === agentId));
      if (state.selectedId !== before || !exists) state = { ...state, selectedAgentId: null, inspectorFocus: null };
    }
    for (const listener of listeners) listener();
  }

  const store: Store = {
    getState: () => state,
    apply(message) {
      if (message.type === 'snapshot') {
        set({ sessions: message.sessions });
      } else if (message.type === 'session') {
        const others = state.sessions.filter((s) => s.id !== message.session.id);
        set({ sessions: [...others, message.session] });
      }
    },
    select(sessionId) {
      if (!state.sessions.some((s) => s.id === sessionId)) return;
      picked = sessionId;
      set({ selectedId: sessionId });
    },
    selectAgent(agentId, focus) {
      set({ selectedAgentId: agentId, inspectorFocus: agentId !== null && focus ? focus : null });
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  listenersOf.set(store, { set });
  return store;
}

export function setConnected(store: Store, connected: boolean): void {
  listenersOf.get(store)?.set({ connected });
}
