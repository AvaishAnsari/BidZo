// src/services/realtime.ts
import { API_ROOT_URL, getValidAccessToken } from './api';

type WebSocketCallback = (data: any) => void;

class RealtimeService {
  private socket: WebSocket | null = null;
  private callbacks: Map<string, Set<WebSocketCallback>> = new Map();
  private isConnecting = false;
  private url: string = '';
  private currentAuctionId: string | undefined = undefined;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private shouldReconnect = false;
  private connectionSeq = 0;

  async connect(auctionId?: string) {
    // Already connected or connecting to the same channel
    if ((this.socket || this.isConnecting) && this.currentAuctionId === auctionId) {
      return;
    }

    // Switching channels: close previous socket without wiping subscribers
    if (this.socket) {
      this.closeSocketOnly();
    }

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    this.currentAuctionId = auctionId;
    this.shouldReconnect = true;
    this.isConnecting = true;
    const seq = ++this.connectionSeq;

    const token = await getValidAccessToken();
    // Abort if disconnect() or another connect() happened while awaiting token
    if (!this.shouldReconnect || seq !== this.connectionSeq) {
      this.isConnecting = false;
      return;
    }

    const rootUrl = new URL(API_ROOT_URL);
    const protocol = rootUrl.protocol === 'https:' ? 'wss:' : 'ws:';
    const host = rootUrl.host;
    const tokenQuery = token ? `?token=${encodeURIComponent(token)}` : '';

    this.url = auctionId
      ? `${protocol}//${host}/ws/auctions/${auctionId}/${tokenQuery}`
      : `${protocol}//${host}/ws/auctions/${tokenQuery}`;

    const ws = new WebSocket(this.url);
    this.socket = ws;

    ws.onopen = () => {
      if (seq !== this.connectionSeq) {
        ws.close();
        return;
      }
      console.log(`[Realtime] Connected to ${this.url}`);
      this.isConnecting = false;
    };

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        const eventType = data.type;

        if (eventType && this.callbacks.has(eventType)) {
          this.callbacks.get(eventType)!.forEach(cb => cb(data));
        }
      } catch (err) {
        console.error('[Realtime] Message parse error:', err);
      }
    };

    ws.onclose = () => {
      if (this.socket === ws) {
        this.socket = null;
      }
      this.isConnecting = false;

      if (this.shouldReconnect && seq === this.connectionSeq) {
        console.log(`[Realtime] Disconnected from ${this.url}`);
        this.reconnectTimer = setTimeout(() => {
          this.reconnectTimer = null;
          if (this.shouldReconnect) {
            this.connect(this.currentAuctionId);
          }
        }, 3000);
      }
    };

    ws.onerror = (err) => {
      if (this.shouldReconnect && seq === this.connectionSeq) {
        console.error('[Realtime] WebSocket error:', err);
      }
    };
  }

  private closeSocketOnly() {
    if (this.socket) {
      const ws = this.socket;
      this.socket = null;
      ws.onclose = null;
      ws.onerror = null;
      if (ws.readyState === WebSocket.OPEN) {
        ws.close();
      } else if (ws.readyState === WebSocket.CONNECTING) {
        ws.onopen = () => ws.close();
      }
    }
    this.isConnecting = false;
  }

  subscribe(eventType: string, callback: WebSocketCallback) {
    if (!this.callbacks.has(eventType)) {
      this.callbacks.set(eventType, new Set());
    }
    this.callbacks.get(eventType)!.add(callback);

    return () => this.unsubscribe(eventType, callback);
  }

  unsubscribe(eventType: string, callback: WebSocketCallback) {
    if (this.callbacks.has(eventType)) {
      this.callbacks.get(eventType)!.delete(callback);
    }
  }

  disconnect() {
    this.shouldReconnect = false;
    this.connectionSeq++;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.closeSocketOnly();
    this.currentAuctionId = undefined;
  }
}

export const realtime = new RealtimeService();
