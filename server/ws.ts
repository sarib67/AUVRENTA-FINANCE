import { WebSocketServer, WebSocket } from 'ws';
import type { Server as HttpServer } from 'node:http';
import { verifyToken } from './auth.ts';
import { db } from './db.ts';
import { isAllowedRequestOrigin } from './middleware/security.ts';

export type WsEventType =
  | 'transaction.created'
  | 'transaction.updated'
  | 'transaction.status_changed'
  | 'account.balance_updated'
  | 'payment.created'
  | 'payment.status_changed'
  | 'notification.created'
  | 'investment.updated'
  | 'automation.executed'
  | 'workspace.task_updated'
  | 'email.delivery_updated';

interface ClientSocket {
  ws: WebSocket;
  userId: number;
  alive: boolean;
}

class WsConnectionManager {
  private wss: WebSocketServer | null = null;
  private clients = new Set<ClientSocket>();
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  attach(server: HttpServer): void {
    if (this.wss) return;
    this.wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });

    this.wss.on('connection', (ws, req) => {
      const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
      const host = typeof req.headers.host === 'string' ? req.headers.host : '';
      if (origin && !isAllowedRequestOrigin(origin, host)) {
        ws.close(4003, 'Origin not permitted');
        return;
      }

      const url = new URL(req.url || '/ws', 'http://localhost');
      const token = url.searchParams.get('token') || '';
      const payload = verifyToken(token);
      if (!payload || payload.type !== 'access') {
        ws.close(4001, 'Unauthorized');
        return;
      }

      const userStatus = db
        .prepare('SELECT account_status FROM users WHERE id = ?')
        .get(payload.sub) as { account_status?: string } | undefined;
      if (!userStatus || userStatus.account_status === 'deactivated') {
        ws.close(4001, 'Account unavailable');
        return;
      }

      const client: ClientSocket = { ws, userId: payload.sub, alive: true };
      this.clients.add(client);

      ws.send(
        JSON.stringify({
          event: 'connection.established',
          data: { userId: payload.sub, activeConnections: this.getUserConnectionCount(payload.sub) },
          timestamp: new Date().toISOString(),
        })
      );

      ws.on('pong', () => {
        client.alive = true;
      });

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString());
          if (msg?.type === 'ping') {
            ws.send(JSON.stringify({ event: 'pong', timestamp: new Date().toISOString() }));
          }
        } catch {
          // Ignore malformed ping frames
        }
      });

      ws.on('close', () => {
        this.clients.delete(client);
      });

      ws.on('error', () => {
        this.clients.delete(client);
      });
    });

    this.heartbeatTimer = setInterval(() => {
      for (const client of this.clients) {
        if (!client.alive) {
          client.ws.terminate();
          this.clients.delete(client);
          continue;
        }
        client.alive = false;
        client.ws.ping();
      }
    }, 30_000);
  }

  getUserConnectionCount(userId: number): number {
    let count = 0;
    for (const c of this.clients) {
      if (c.userId === userId && c.ws.readyState === WebSocket.OPEN) count++;
    }
    return count;
  }

  broadcastToUser(userId: number, event: WsEventType, data: unknown): void {
    const message = JSON.stringify({
      event,
      data,
      timestamp: new Date().toISOString(),
    });
    for (const client of this.clients) {
      if (client.userId === userId && client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(message);
      }
    }
  }

  close(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    this.wss?.close();
    this.wss = null;
    this.clients.clear();
  }
}

export const wsManager = new WsConnectionManager();
