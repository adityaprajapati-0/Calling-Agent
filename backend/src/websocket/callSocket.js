const WebSocket = require('ws');
const jwt = require('jsonwebtoken');
const { getClient, getSubscriber } = require('../config/redis');

const clients = new Map();

const parseCallId = (url) => {
  const match = url.match(/\/ws\/calls\/([a-f0-9-]{36})/);
  return match ? match[1] : null;
};

const authenticateWsToken = (token) => {
  try {
    return jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return null;
  }
};

const setupWebSocket = (server) => {
  const wss = new WebSocket.Server({ server, path: '/ws/calls' });

  wss.on('connection', async (ws, req) => {
    const callId = parseCallId(req.url);
    if (!callId) {
      ws.close(4000, 'Invalid call ID');
      return;
    }

    const url = new URL(req.url, 'ws://localhost');
    const token = url.searchParams.get('token');
    if (!token) {
      ws.close(4001, 'Missing auth token');
      return;
    }

    const decoded = authenticateWsToken(token);
    if (!decoded) {
      ws.close(4002, 'Invalid auth token');
      return;
    }

    const userId = decoded.sub;
    const clientKey = `${callId}:${userId}`;

    clients.set(clientKey, ws);
    console.log(`WS connected: call=${callId} user=${userId}`);

    const redis = await getClient();
    const liveData = await redis.get(`call:live:${callId}`);
    if (liveData) {
      ws.send(JSON.stringify({ type: 'state', data: JSON.parse(liveData) }));
    }

    ws.on('message', async (rawMsg) => {
      try {
        const msg = JSON.parse(rawMsg.toString());

        if (msg.type === 'transcript_chunk') {
          const live = JSON.parse(await redis.get(`call:live:${callId}`) || '{}');
          live.transcript = ((live.transcript || '') + ' ' + msg.chunk).trim();
          await redis.set(`call:live:${callId}`, JSON.stringify(live), { EX: 600 });

          broadcast(callId, { type: 'transcript_update', transcript: live.transcript });
        }

        if (msg.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong' }));
        }
      } catch (e) {
        ws.send(JSON.stringify({ type: 'error', message: 'Invalid message format' }));
      }
    });

    ws.on('close', () => {
      clients.delete(clientKey);
      console.log(`WS disconnected: call=${callId} user=${userId}`);
    });

    ws.on('error', (err) => {
      console.error(`WS error call=${callId}:`, err.message);
      clients.delete(clientKey);
    });
  });

  subscribeToClassificationResults();

  return wss;
};

const broadcast = (callId, payload) => {
  const message = JSON.stringify(payload);
  for (const [key, ws] of clients.entries()) {
    if (key.startsWith(`${callId}:`) && ws.readyState === WebSocket.OPEN) {
      ws.send(message);
    }
  }
};

const subscribeToClassificationResults = async () => {
  try {
    const sub = await getSubscriber();
    await sub.subscribe('classification:result', (message) => {
      try {
        const result = JSON.parse(message);
        const { call_id, ...data } = result;
        broadcast(call_id, { type: 'classification_result', data });
      } catch (e) {
        console.error('Failed to parse classification result:', e.message);
      }
    });
    console.log('✅ WebSocket subscribed to classification results');
  } catch (err) {
    console.error('Failed to subscribe to Redis channel:', err.message);
  }
};

module.exports = { setupWebSocket, broadcast };
