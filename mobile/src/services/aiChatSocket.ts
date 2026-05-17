import AsyncStorage from '@react-native-async-storage/async-storage';

// AI Worker is exposed directly via the emulator loopback
// (not routed through the Node backend — avoids auth complexity for the chat MVP)
const AI_WS_BASE = 'ws://10.0.2.2:8000';

export type ChatWsMessage =
  | { type: 'reply';   text: string; latency_ms: number }
  | { type: 'typing' }
  | { type: 'pong'   }
  | { type: 'error';  message: string };

type MessageHandler = (msg: ChatWsMessage) => void;
type OpenHandler    = () => void;
type CloseHandler   = (code: number) => void;

class AiChatSocket {
  private ws: WebSocket | null = null;
  private handlers:  MessageHandler[] = [];
  private onOpenCbs: OpenHandler[]    = [];
  private onCloseCbs: CloseHandler[]  = [];
  private pingTimer: ReturnType<typeof setInterval> | null = null;

  connect(): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) return;

    const url = `${AI_WS_BASE}/ws/chat`;
    this.ws = new WebSocket(url);

    this.ws.onopen = () => {
      this.startPing();
      this.onOpenCbs.forEach((cb) => cb());
    };

    this.ws.onmessage = (event) => {
      try {
        const msg: ChatWsMessage = JSON.parse(event.data);
        this.handlers.forEach((h) => h(msg));
      } catch {}
    };

    this.ws.onclose = (event) => {
      this.stopPing();
      this.onCloseCbs.forEach((cb) => cb(event.code));
    };

    this.ws.onerror = () => {
      this.ws?.close();
    };
  }

  send(text: string): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'message', text }));
    }
  }

  onMessage(handler: MessageHandler): () => void {
    this.handlers.push(handler);
    return () => { this.handlers = this.handlers.filter((h) => h !== handler); };
  }

  onOpen(cb: OpenHandler): () => void {
    this.onOpenCbs.push(cb);
    return () => { this.onOpenCbs = this.onOpenCbs.filter((h) => h !== cb); };
  }

  onClose(cb: CloseHandler): () => void {
    this.onCloseCbs.push(cb);
    return () => { this.onCloseCbs = this.onCloseCbs.filter((h) => h !== cb); };
  }

  disconnect(): void {
    this.stopPing();
    this.handlers  = [];
    this.onOpenCbs = [];
    this.onCloseCbs = [];
    this.ws?.close(1000, 'User left');
    this.ws = null;
  }

  get isOpen(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  private startPing(): void {
    this.pingTimer = setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'ping' }));
      }
    }, 25000);
  }

  private stopPing(): void {
    if (this.pingTimer) { clearInterval(this.pingTimer); this.pingTimer = null; }
  }
}

export const aiChatSocket = new AiChatSocket();
