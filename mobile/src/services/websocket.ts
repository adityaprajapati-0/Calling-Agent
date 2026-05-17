import AsyncStorage from '@react-native-async-storage/async-storage';
import { Config } from '../config';

const WS_BASE: string = Config.WS_BASE_URL;

type MessageHandler = (msg: WebSocketMessage) => void;

export interface WebSocketMessage {
  type:
    | 'state'
    | 'transcript_update'
    | 'classification_result'
    | 'pong'
    | 'error';
  data?: Record<string, unknown>;
  transcript?: string;
  message?: string;
}

class CallWebSocket {
  private ws: WebSocket | null = null;
  private callId: string | null = null;
  private handlers: MessageHandler[] = [];
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts = 0;
  private readonly MAX_RECONNECTS = 5;

  async connect(callId: string): Promise<void> {
    const token = await AsyncStorage.getItem('access_token');
    if (!token) throw new Error('No auth token');

    this.callId = callId;
    const url = `${WS_BASE}/ws/calls/${callId}?token=${encodeURIComponent(token)}`;

    this.ws = new WebSocket(url);

    this.ws.onopen = () => {
      this.reconnectAttempts = 0;
      this.startPing();
    };

    this.ws.onmessage = (event) => {
      try {
        const msg: WebSocketMessage = JSON.parse(event.data);
        this.handlers.forEach((h) => h(msg));
      } catch {}
    };

    this.ws.onclose = (event) => {
      if (event.code !== 1000 && this.reconnectAttempts < this.MAX_RECONNECTS) {
        this.scheduleReconnect();
      }
    };

    this.ws.onerror = () => {
      this.scheduleReconnect();
    };
  }

  send(msg: object): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  sendTranscriptChunk(chunk: string): void {
    this.send({ type: 'transcript_chunk', chunk });
  }

  onMessage(handler: MessageHandler): () => void {
    this.handlers.push(handler);
    return () => {
      this.handlers = this.handlers.filter((h) => h !== handler);
    };
  }

  disconnect(): void {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.handlers = [];
    this.ws?.close(1000, 'User disconnected');
    this.ws = null;
    this.callId = null;
  }

  private scheduleReconnect(): void {
    if (!this.callId) return;
    const delay = Math.min(1000 * 2 ** this.reconnectAttempts, 30000);
    this.reconnectAttempts++;
    this.reconnectTimer = setTimeout(() => {
      if (this.callId) this.connect(this.callId);
    }, delay);
  }

  private pingTimer: ReturnType<typeof setInterval> | null = null;

  private startPing(): void {
    this.pingTimer = setInterval(() => {
      this.send({ type: 'ping' });
    }, 25000);
  }
}

export const callSocket = new CallWebSocket();
