import 'dotenv/config';
import { WebSocketServer, WebSocket } from 'ws';
import Redis from 'ioredis';
import { connectDb } from '../lib/db';
import { authorizeRide, verifyAuthToken } from '../lib/wsAuthorization';

const WS_PORT = Number(process.env.WS_PORT || 4001);
const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';

// Track connections per rideId: Map<rideId, Set<WebSocket>>
const rideRooms = new Map<string, Set<WebSocket>>();
// Track which rideId a socket is listening to: Map<WebSocket, string>
const socketToRide = new Map<WebSocket, string>();

// Dedicated Redis subscriber instance
const redisSub = new Redis(REDIS_URL, {
  maxRetriesPerRequest: null,
  lazyConnect: true,
});

redisSub.on('error', (err) => {
  console.error('[WS-Redis] Subscriber error:', err.message);
});

// Broadcast Redis Pub/Sub message to all connected clients in the ride room
redisSub.on('message', (channel: string, message: string) => {
  // Channel format: ride:live:<rideId>
  if (!channel.startsWith('ride:live:')) return;
  const rideId = channel.slice('ride:live:'.length);
  const clients = rideRooms.get(rideId);
  if (!clients || clients.size === 0) return;

  for (const client of clients) {
    if (client.readyState === WebSocket.OPEN) {
      if (client.bufferedAmount > 65536) { client.terminate(); continue; }
      client.send(message);
    }
  }
});

function subscribeSocketToRide(ws: WebSocket, rideId: string) {
  // Unsubscribe from previous ride if switching
  const prevRideId = socketToRide.get(ws);
  if (prevRideId && prevRideId !== rideId) {
    unsubscribeSocket(ws);
  }

  socketToRide.set(ws, rideId);
  let room = rideRooms.get(rideId);
  if (!room) {
    room = new Set();
    rideRooms.set(rideId, room);
    // Subscribe Redis to this ride channel
    redisSub.subscribe(`ride:live:${rideId}`).catch((err) => {
      console.error(`[WS] Failed to subscribe Redis channel ride:live:${rideId}:`, err);
    });
  }
  room.add(ws);
}

function unsubscribeSocket(ws: WebSocket) {
  const rideId = socketToRide.get(ws);
  if (!rideId) return;

  socketToRide.delete(ws);
  const room = rideRooms.get(rideId);
  if (room) {
    room.delete(ws);
    if (room.size === 0) {
      rideRooms.delete(rideId);
      // Unsubscribe Redis channel when no clients are left watching this ride
      redisSub.unsubscribe(`ride:live:${rideId}`).catch(() => {});
    }
  }
}

async function startServer() {
  await connectDb();
  await redisSub.connect().catch((err) => {
    console.warn('[WS] Redis subscriber initial connect warning:', err.message);
  });

  const wss = new WebSocketServer({ port: WS_PORT, host: process.env.WS_HOST || '127.0.0.1', maxPayload: 4096, perMessageDeflate: false }, () => {
    console.log(`[WebSocket Server] Running on port ${WS_PORT} (Redis Pub/Sub active)`);
  });

  wss.on('connection', (ws: WebSocket, req) => {
    const url = new URL(req.url || '', `http://${req.headers.host || 'localhost'}`);
    const token = url.searchParams.get('token') || '';
    const initialRideId = url.searchParams.get('rideId');
    let closed = false;
    let messageCount = 0;
    let messageWindow = Date.now();
    let queuedMessages = 0;

    function reject() {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ event: 'error', message: 'Unauthorized or forbidden' }));
        ws.close(4001, 'Unauthorized or forbidden');
      }
      closed = true;
      unsubscribeSocket(ws);
    }

    async function subscribe(rideId: string) {
      await authorizeRide(token, rideId);
      if (closed || ws.readyState !== WebSocket.OPEN) return;
      subscribeSocketToRide(ws, rideId);
      ws.send(JSON.stringify({ event: 'subscribed', rideId }));
    }

    // Serialize authentication and subscriptions so messages cannot bypass a
    // pending connection check or race a previous subscription.
    let pending = (async () => {
      await verifyAuthToken(token);
      if (initialRideId) await subscribe(initialRideId);
    })().catch(reject);

    ws.on('message', (raw) => {
      if (Date.now() - messageWindow >= 60000) { messageWindow = Date.now(); messageCount = 0; }
      if (++messageCount > 60 || queuedMessages >= 4) { reject(); ws.terminate(); return; }
      queuedMessages++;
      pending = pending.then(async () => {
        if (closed) return;
        let payload;
        try { payload = JSON.parse(raw.toString()); } catch { return; }
        if (payload?.action === 'subscribe' && typeof payload.rideId === 'string') {
          await subscribe(payload.rideId);
        } else if (payload?.action === 'ping' && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ event: 'pong', timestamp: Date.now() }));
        }
      }).catch(reject).finally(() => { queuedMessages--; });
    });

    // Recheck account status and token expiration on long-lived connections.
    const authCheck = setInterval(() => {
      pending = pending.then(async () => {
        if (closed) return;
        const rideId = socketToRide.get(ws);
        if (rideId) await authorizeRide(token, rideId);
        else await verifyAuthToken(token);
      }).catch(reject);
    }, 30000);
    ws.on('close', () => {
      closed = true;
      clearInterval(authCheck);
      unsubscribeSocket(ws);
    });
    ws.on('error', () => {
      clearInterval(authCheck);
      reject();
    });
  });

  // Keep-alive heartbeat: ping clients every 30s to prune dead mobile connections
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.ping();
      }
    }
  }, 30000);

  function shutdown() {
    console.log('[WebSocket Server] Shutting down...');
    clearInterval(heartbeat);
    redisSub.disconnect();
    wss.close(() => process.exit(0));
  }

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

startServer().catch((err) => {
  console.error('[WebSocket Server] Fatal startup error:', err);
  process.exit(1);
});
