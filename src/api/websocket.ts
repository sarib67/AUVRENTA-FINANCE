export type WsStatus = 'disconnected' | 'connecting' | 'connected';

export interface WsMessage<T = unknown> {
  event: string;
  data: T;
  timestamp: string;
}

type EventCallback = (data: unknown, msg: WsMessage) => void;
type StatusCallback = (status: WsStatus) => void;

const MAX_RECONNECT_DELAY_MS = 30_000;
const BASE_RECONNECT_DELAY_MS = 1_000;

class WebSocketService {
  private socket: WebSocket | null = null;
  private token: string | null = null;
  private status: WsStatus = 'disconnected';
  private listeners = new Map<string, Set<EventCallback>>();
  private statusListeners = new Set<StatusCallback>();
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private manualDisconnect = false;
  private lifecycleBound = false;

  private onOnline = () => {
    if (!this.manualDisconnect && this.token && this.status === 'disconnected') {
      this.reconnectAttempts = 0;
      this.openSocket();
    }
  };

  private onVisibilityChange = () => {
    if (
      document.visibilityState === 'visible' &&
      !this.manualDisconnect &&
      this.token &&
      this.status === 'disconnected'
    ) {
      this.reconnectAttempts = 0;
      this.openSocket();
    }
  };

  private bindLifecycleListeners() {
    if (this.lifecycleBound || typeof window === 'undefined') return;
    this.lifecycleBound = true;
    window.addEventListener('online', this.onOnline);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
  }

  private unbindLifecycleListeners() {
    if (!this.lifecycleBound || typeof window === 'undefined') return;
    this.lifecycleBound = false;
    window.removeEventListener('online', this.onOnline);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
  }

  connect(token: string) {
    if (this.socket && this.token === token && this.status !== 'disconnected') return;
    this.token = token;
    this.manualDisconnect = false;
    this.bindLifecycleListeners();
    this.openSocket();
  }

  private openSocket() {
    if (!this.token) return;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.socket) {
      const old = this.socket;
      old.onopen = null;
      old.onmessage = null;
      old.onclose = null;
      old.onerror = null;
      old.close();
      this.socket = null;
    }

    this.setStatus('connecting');
    const explicitBase = import.meta.env.VITE_WS_URL;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const base = explicitBase || `${protocol}//${window.location.host}`;
    const url = `${base.replace(/\/$/, '')}/ws?token=${encodeURIComponent(this.token)}`;

    const ws = new WebSocket(url);
    this.socket = ws;

    ws.onopen = () => {
      this.reconnectAttempts = 0;
      this.setStatus('connected');
    };

    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data) as WsMessage;
        const handlers = this.listeners.get(msg.event);
        if (handlers) {
          for (const cb of handlers) cb(msg.data, msg);
        }
        const wildcard = this.listeners.get('*');
        if (wildcard) {
          for (const cb of wildcard) cb(msg.data, msg);
        }
      } catch {
        // Ignore malformed frame
      }
    };

    ws.onclose = () => {
      if (this.socket === ws) {
        this.socket = null;
      }
      this.setStatus('disconnected');
      if (!this.manualDisconnect && this.token) {
        // Exponential backoff with jitter (prevents reconnect storms)
        const expDelay = Math.min(
          MAX_RECONNECT_DELAY_MS,
          BASE_RECONNECT_DELAY_MS * Math.pow(1.6, this.reconnectAttempts)
        );
        const jitter = Math.round(expDelay * (0.15 * Math.random()));
        this.reconnectAttempts++;
        this.reconnectTimer = setTimeout(() => this.openSocket(), expDelay + jitter);
      }
    };

    ws.onerror = () => {
      // Handled in onclose
    };
  }

  disconnect() {
    this.manualDisconnect = true;
    this.token = null;
    this.unbindLifecycleListeners();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.socket) {
      const old = this.socket;
      old.onopen = null;
      old.onmessage = null;
      old.onclose = null;
      old.onerror = null;
      old.close();
      this.socket = null;
    }
    this.setStatus('disconnected');
  }

  subscribe(event: string, callback: EventCallback): () => void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(callback);
    return () => {
      const set = this.listeners.get(event);
      if (!set) return;
      set.delete(callback);
      if (set.size === 0) {
        this.listeners.delete(event);
      }
    };
  }

  onStatusChange(callback: StatusCallback): () => void {
    this.statusListeners.add(callback);
    callback(this.status);
    return () => {
      this.statusListeners.delete(callback);
    };
  }

  private setStatus(next: WsStatus) {
    if (this.status === next) return;
    this.status = next;
    for (const cb of this.statusListeners) cb(next);
  }
}

export const wsService = new WebSocketService();
