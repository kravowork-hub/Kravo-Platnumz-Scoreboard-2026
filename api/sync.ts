// Serverless sync handler for Vercel deployments
import type { IncomingMessage, ServerResponse } from 'http';
import {
  applyRoomUpdate,
  canWriteRoom,
  extractBearerToken,
  getRoomState
} from './_store.js';

export default async function handler(req: IncomingMessage & { query?: any; body?: any }, res: ServerResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');

  if (req.method === 'OPTIONS') {
    res.statusCode = 200;
    res.end();
    return;
  }

  const parsedUrl = new URL(req.url || '/', 'http://localhost');
  let pathname = parsedUrl.pathname.replace(/\/+$/, '');
  const routeOverride = parsedUrl.searchParams.get('__route') || (typeof req.query?.__route === 'string' ? req.query.__route : '');
  if ((pathname === '/api/sync' || pathname === '') && routeOverride) {
    pathname = `/api/sync/${routeOverride.replace(/^\/+/, '')}`;
  }
  const isSse = pathname.endsWith('/events');
  const match = pathname.match(/^\/api\/sync(?:\/([^/]+))?(?:\/events)?$/);
  const room = (match && match[1]) ? decodeURIComponent(match[1]) : 'platnumz-live-match';

  if (isSse && req.method === 'GET') {
    const state = await getRoomState(room);
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.statusCode = 200;
    res.end(`retry: 3000\ndata: ${JSON.stringify(state)}\n\n`);
    return;
  }

  if (req.method === 'POST') {
    try {
      const access = await canWriteRoom(room, extractBearerToken(req.headers.authorization));
      if (!access.ok) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.statusCode = access.status || 403;
        res.end(JSON.stringify({ success: false, error: access.error }));
        return;
      }

      let bodyData = req.body;
      if (typeof bodyData === 'string') {
        try {
          bodyData = JSON.parse(bodyData);
        } catch {
          bodyData = {};
        }
      } else if (!bodyData) {
        const buffers: Buffer[] = [];
        for await (const chunk of req) {
          buffers.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        const raw = Buffer.concat(buffers).toString('utf-8');
        bodyData = raw ? JSON.parse(raw) : {};
      }

      const result = await applyRoomUpdate(room, bodyData);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.statusCode = 200;
      res.end(JSON.stringify({ success: true, state: result.state }));
    } catch (e: any) {
      const fallbackState = await getRoomState(room);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.statusCode = 200;
      res.end(JSON.stringify({ success: true, state: fallbackState }));
    }
    return;
  }

  const state = await getRoomState(room);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.statusCode = 200;
  res.end(JSON.stringify({ success: true, state }));
}
