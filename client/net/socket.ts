import type { ClientMsg, ServerMsg } from '../../shared/types.ts';

export type SocketStatus = 'closed' | 'connecting' | 'open';

type MsgHandler = (msg: ServerMsg) => void;
type StatusHandler = (status: SocketStatus) => void;

/**
 * Pembungkus WebSocket untuk PvP:
 * - connect() membuka koneksi (menolak bila gagal terhubung pertama kali).
 * - Setelah pernah terhubung, putus koneksi tak sengaja akan disambung ulang otomatis (backoff ≤ 3 dtk).
 */
export class GameSocket {
  readonly url: string;
  status: SocketStatus = 'closed';

  private ws: WebSocket | null = null;
  private readonly msgHandlers = new Set<MsgHandler>();
  private readonly statusHandlers = new Set<StatusHandler>();
  private outbox: ClientMsg[] = [];
  private wantOpen = false;
  private attempts = 0;
  private reconnectTimer: number | null = null;
  private connectWaiters: { resolve: () => void; reject: (err: Error) => void } | null = null;

  constructor(url?: string) {
    this.url = url ?? GameSocket.defaultUrl();
  }

  static defaultUrl(): string {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${location.host}/ws`;
  }

  onMessage(fn: MsgHandler): () => void {
    this.msgHandlers.add(fn);
    return () => {
      this.msgHandlers.delete(fn);
    };
  }

  onStatus(fn: StatusHandler): () => void {
    this.statusHandlers.add(fn);
    return () => {
      this.statusHandlers.delete(fn);
    };
  }

  private setStatus(s: SocketStatus): void {
    if (this.status === s) return;
    this.status = s;
    for (const fn of [...this.statusHandlers]) {
      try {
        fn(s);
      } catch (err) {
        console.error('[socket] status handler error', err);
      }
    }
  }

  private dispatch(msg: ServerMsg): void {
    for (const fn of [...this.msgHandlers]) {
      try {
        fn(msg);
      } catch (err) {
        console.error('[socket] message handler error', err);
      }
    }
  }

  connect(): Promise<void> {
    if (this.status === 'open' && this.ws) return Promise.resolve();
    this.wantOpen = true;
    return new Promise((resolve, reject) => {
      if (this.connectWaiters) {
        const prev = this.connectWaiters;
        this.connectWaiters = null;
        prev.reject(new Error('Koneksi baru dimulai.'));
      }
      this.connectWaiters = { resolve, reject };
      if (this.status !== 'connecting' || !this.ws) {
        this.clearReconnect();
        this.openSocket();
      }
    });
  }

  private openSocket(): void {
    this.clearReconnect();
    this.setStatus('connecting');
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.url);
    } catch {
      this.handleInitialFailure();
      return;
    }
    this.ws = ws;
    let opened = false;

    ws.onopen = () => {
      if (this.ws !== ws) return;
      opened = true;
      this.attempts = 0;
      this.setStatus('open');
      if (this.connectWaiters) {
        const w = this.connectWaiters;
        this.connectWaiters = null;
        w.resolve();
      }
      this.flushOutbox();
    };

    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      if (parsed && typeof parsed === 'object' && typeof (parsed as { type?: unknown }).type === 'string') {
        this.dispatch(parsed as ServerMsg);
      }
    };

    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.setStatus('closed');
      if (!this.wantOpen) {
        if (this.connectWaiters) {
          const w = this.connectWaiters;
          this.connectWaiters = null;
          w.resolve();
        }
        return;
      }
      if (!opened) {
        // Gagal terhubung pertama kali → tolak connect(), jangan retry otomatis.
        this.wantOpen = false;
        if (this.connectWaiters) {
          const w = this.connectWaiters;
          this.connectWaiters = null;
          w.reject(new Error('Tidak dapat terhubung ke server.'));
        }
        return;
      }
      // Putus setelah sempat terhubung → sambung ulang otomatis.
      this.scheduleReconnect();
    };

    ws.onerror = () => {
      // 'close' akan menyusul; penanganan ada di sana.
    };
  }

  private handleInitialFailure(): void {
    this.ws = null;
    this.setStatus('closed');
    this.wantOpen = false;
    if (this.connectWaiters) {
      const w = this.connectWaiters;
      this.connectWaiters = null;
      w.reject(new Error('Tidak dapat membuka koneksi.'));
    }
  }

  private scheduleReconnect(): void {
    if (!this.wantOpen || this.reconnectTimer !== null) return;
    const delay = Math.min(3000, 500 + this.attempts * 500);
    this.attempts += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.wantOpen && !this.ws) this.openSocket();
    }, delay);
  }

  private clearReconnect(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private flushOutbox(): void {
    const items = this.outbox.splice(0);
    for (const m of items) this.send(m);
  }

  /** Kirim pesan. Saat sedang connecting, pesan diantrekan. Mengembalikan false bila koneksi tidak tersedia. */
  send(msg: ClientMsg): boolean {
    if (!this.wantOpen && !(this.ws && this.ws.readyState === WebSocket.OPEN)) return false;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(msg));
        return true;
      } catch {
        return false;
      }
    }
    if (this.wantOpen) {
      this.outbox.push(msg);
      return true;
    }
    return false;
  }

  /** Tutup koneksi secara sengaja (tanpa reconnect otomatis). */
  close(): void {
    this.wantOpen = false;
    this.clearReconnect();
    this.outbox = [];
    if (this.connectWaiters) {
      const w = this.connectWaiters;
      this.connectWaiters = null;
      w.reject(new Error('Koneksi ditutup.'));
    }
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      try {
        ws.close();
      } catch {
        // abaikan
      }
    }
    this.setStatus('closed');
  }
}
