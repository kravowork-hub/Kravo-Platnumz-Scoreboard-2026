import express from 'express';
import http from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import { exec } from 'child_process';
import util from 'util';

const execAsync = util.promisify(exec);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function startServer() {
  const app = express();
  app.use(express.json());
  app.use(express.text({ type: 'text/plain' }));

  // Comprehensive CORS headers for OBS Studio and external clients
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS, PUT, DELETE');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
    if (req.method === 'OPTIONS') {
      return res.sendStatus(200);
    }
    next();
  });

  // Ensure OBS overlay HTML is never stale-cached by browsers or service workers
  app.get('/overlay.html', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    next();
  });

  // Serve static files from public
  app.use(express.static(path.join(__dirname, 'public')));

  // Explicit PWA Manifest Endpoint (supports both .webmanifest and .json for PWABuilder)
  app.get(['/manifest.webmanifest', '/manifest.json'], async (_req, res) => {
    try {
      const fs = await import('fs/promises');
      let manifestPath = path.join(__dirname, 'public', 'manifest.webmanifest');
      try {
        await fs.access(manifestPath);
      } catch {
        manifestPath = path.join(__dirname, 'dist', 'manifest.webmanifest');
      }
      const content = await fs.readFile(manifestPath, 'utf-8');
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.send(content);
    } catch (e: any) {
      res.status(404).send('Manifest not found');
    }
  });

  // Explicit PWA Service Worker Endpoint (use live dev-dist SW in dev so stale precaches are purged)
  app.get('/sw.js', async (_req, res, next) => {
    try {
      const fs = await import('fs/promises');
      const devSwPath = path.join(__dirname, 'dev-dist', 'sw.js');
      try {
        await fs.access(devSwPath);
        const content = await fs.readFile(devSwPath, 'utf-8');
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Service-Worker-Allowed', '/');
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        return res.send(content);
      } catch {
        next();
      }
    } catch {
      next();
    }
  });

  // Explicit PWA Workbox runtime bundle endpoint
  app.get(/^\/workbox-[a-f0-9]+\.js$/, async (req, res, next) => {
    try {
      const fs = await import('fs/promises');
      const file = req.path.replace(/^\//, '');
      let filePath = path.join(__dirname, 'dev-dist', file);
      try {
        await fs.access(filePath);
      } catch {
        filePath = path.join(__dirname, 'dist', file);
      }
      const content = await fs.readFile(filePath, 'utf-8');
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      return res.send(content);
    } catch {
      next();
    }
  });

  // Explicit registerSW.js endpoint
  app.get('/registerSW.js', async (_req, res, next) => {
    try {
      const fs = await import('fs/promises');
      let filePath = path.join(__dirname, 'dev-dist', 'registerSW.js');
      try {
        await fs.access(filePath);
      } catch {
        filePath = path.join(__dirname, 'dist', 'registerSW.js');
      }
      const content = await fs.readFile(filePath, 'utf-8');
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      return res.send(content);
    } catch {
      next();
    }
  });

  // Real-time synchronization memory hub with disk persistence
  const roomStates = new Map<string, any>();
  const roomListeners = new Map<string, Set<express.Response>>();
  const wsRoomClients = new Map<string, Set<WebSocket>>();
  const wsClientRoom = new WeakMap<WebSocket, string>();
  const STATE_FILE = path.join(__dirname, '.match-state.json');

  // Load persisted rooms from disk if available
  try {
    const fs = await import('fs/promises');
    const raw = await fs.readFile(STATE_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      Object.entries(parsed).forEach(([k, v]) => {
        roomStates.set(k, v);
      });
      console.log('Loaded persisted match states from disk:', Object.keys(parsed));
    }
  } catch (e) {
    // File not found or invalid on first start
  }

  // If default room has not been loaded from disk, set with initial baseline updatedAt: 1
  // so any client-entered details with real timestamps take immediate priority
  if (!roomStates.has('platnumz-live-match')) {
    roomStates.set('platnumz-live-match', {
      name1: 'PLAYER 1',
      name2: 'PLAYER 2',
      nameBold1: true,
      nameBold2: true,
      score1: 0,
      score2: 0,
      br1: 0,
      br2: 0,
      raceTo: 5,
      flag1: '🇿🇼',
      flag2: '🇿🇼',
      tournament: 'CHALLENGE MATCH',
      venue: 'HARARE, ZIMBABWE',
      pot: '$500',
      showPot: true,
      brand: 'KRAVO PLATNUMZ OFFICIAL',
      room: 'platnumz-live-match',
      overlayPosition: 'bottom',
      overlayTheme: 'royal',
      winnerBannerStyle: 'popup',
      activeShooter: 0,
      timeoutPlayer: 0,
      timeoutStartedAt: 0,
      timeoutDurationSec: 300,
      updatedAt: 1
    });
  }

  // Debounced persistence helper to write state to disk
  let saveTimeout: NodeJS.Timeout | null = null;
  const persistStates = () => {
    if (saveTimeout) clearTimeout(saveTimeout);
    saveTimeout = setTimeout(async () => {
      try {
        const fs = await import('fs/promises');
        const obj: Record<string, any> = {};
        roomStates.forEach((val, key) => {
          obj[key] = val;
        });
        await fs.writeFile(STATE_FILE, JSON.stringify(obj, null, 2), 'utf-8');
      } catch (err) {
        console.error('Failed to write match-state.json:', err);
      }
    }, 50);
  };

  const broadcastToRoom = (room: string, state: any, options?: { excludeWs?: WebSocket | null; forceReset?: boolean }) => {
    const outgoingState = options?.forceReset ? { ...state, forceReset: true } : state;

    const listeners = roomListeners.get(room);
    if (listeners && listeners.size > 0) {
      const ssePayload = `data: ${JSON.stringify(outgoingState)}\n\n`;
      listeners.forEach((clientRes) => {
        try {
          clientRes.write(ssePayload);
        } catch (err) {}
      });
    }

    const wsClients = wsRoomClients.get(room);
    if (wsClients && wsClients.size > 0) {
      const wsPayload = JSON.stringify({ type: 'state', room, state: outgoingState });
      wsClients.forEach((ws) => {
        if (ws === options?.excludeWs) return;
        if (ws.readyState === WebSocket.OPEN) {
          try {
            ws.send(wsPayload);
          } catch (err) {}
        }
      });
    }
  };

  const applyRoomUpdate = (rawRoom: string, incoming: any, excludeWs?: WebSocket | null) => {
    const room = (rawRoom || 'platnumz-live-match').trim().slice(0, 80) || 'platnumz-live-match';
    if (!incoming || typeof incoming !== 'object') {
      return { updated: false, state: roomStates.get(room) || roomStates.get('platnumz-live-match') };
    }

    const existing = roomStates.get(room) || {};
    const incomingTime = Number(incoming.updatedAt) || 0;
    const existingTime = Number(existing.updatedAt) || 0;
    const isForceReset = incoming.forceReset === true;

    if (isForceReset || incomingTime >= existingTime || existingTime <= 1) {
      const cleanIncoming = { ...incoming };
      delete cleanIncoming.forceReset;
      const nextTime = isForceReset
        ? Math.max(incomingTime || Date.now(), existingTime + 1, Date.now())
        : incomingTime > 0
          ? incomingTime
          : Date.now();

      const merged = {
        ...existing,
        ...cleanIncoming,
        room,
        updatedAt: nextTime
      };
      roomStates.set(room, merged);
      persistStates();
      broadcastToRoom(room, merged, { excludeWs, forceReset: isForceReset });
      return { updated: true, state: merged };
    }

    return { updated: false, state: roomStates.get(room) };
  };

  // Public Firebase Web Config endpoint so standalone overlay.html can subscribe directly to Firestore
  app.get('/api/firebase-config', async (_req, res) => {
    try {
      const fs = await import('fs/promises');
      const configPath = path.join(__dirname, 'firebase-applet-config.json');
      const raw = await fs.readFile(configPath, 'utf-8');
      const cfg = JSON.parse(raw);
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.json({
        success: true,
        config: {
          projectId: cfg.projectId,
          appId: cfg.appId,
          apiKey: cfg.apiKey,
          authDomain: cfg.authDomain,
          firestoreDatabaseId: cfg.firestoreDatabaseId,
          storageBucket: cfg.storageBucket,
          messagingSenderId: cfg.messagingSenderId
        }
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: 'Firebase configuration unavailable' });
    }
  });

  // Get current state of a room
  app.get('/api/sync/:room', (req, res) => {
    const room = (req.params.room || 'platnumz-live-match').trim().slice(0, 80) || 'platnumz-live-match';
    const state = roomStates.get(room) || roomStates.get('platnumz-live-match');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.json({ success: true, state });
  });

  // Publish state update to a room
  app.post('/api/sync/:room', (req, res) => {
    const room = (req.params.room || 'platnumz-live-match').trim().slice(0, 80) || 'platnumz-live-match';
    let body = req.body;
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch (e) { body = null; }
    }
    const result = applyRoomUpdate(room, body);
    res.json({ success: true, state: result.state });
  });

  // Real-time Server-Sent Events stream for instant OBS overlay updates
  app.get('/api/sync/:room/events', (req, res) => {
    const room = (req.params.room || 'platnumz-live-match').trim().slice(0, 80) || 'platnumz-live-match';
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.flushHeaders?.();

    if (!roomListeners.has(room)) {
      roomListeners.set(room, new Set());
    }
    roomListeners.get(room)!.add(res);

    const currentState = roomStates.get(room) || roomStates.get('platnumz-live-match');
    if (currentState) {
      res.write(`data: ${JSON.stringify(currentState)}\n\n`);
    }

    const pingInterval = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch (e) {}
    }, 20000);

    req.on('close', () => {
      clearInterval(pingInterval);
      roomListeners.get(room)?.delete(res);
    });
  });

  // Git Status API
  app.get('/api/git-status', async (_req, res) => {
    try {
      const repoPath = path.join(__dirname, 'repo_src');
      const { stdout: logOut } = await execAsync('git log -n 5 --oneline', { cwd: repoPath });
      const { stdout: statusOut } = await execAsync('git status -s', { cwd: repoPath });
      const { stdout: branchOut } = await execAsync('git branch --show-current', { cwd: repoPath });
      res.json({
        success: true,
        branch: branchOut.trim(),
        log: logOut.trim(),
        status: statusOut.trim() || 'Working tree clean (Ready to push)'
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message });
    }
  });

  // Git Push API with Personal Access Token
  app.post('/api/git-push', async (req, res) => {
    const { token, branch = 'main' } = req.body;
    if (!token || typeof token !== 'string') {
      return res.status(400).json({ success: false, error: 'GitHub Personal Access Token is required.' });
    }
    try {
      const cleanToken = token.trim();
      const repoPath = path.join(__dirname, 'repo_src');
      // Push via authenticated HTTPS
      const pushUrl = `https://${cleanToken}@github.com/kravowork-hub/Platnumz-Scoreboard.git`;
      const { stdout, stderr } = await execAsync(`git push "${pushUrl}" ${branch}`, { cwd: repoPath });
      res.json({
        success: true,
        message: 'Successfully pushed to github.com/kravowork-hub/Platnumz-Scoreboard',
        output: stdout || stderr
      });
    } catch (e: any) {
      // Mask token in output for security
      const safeError = (e.message || '').replace(new RegExp(token, 'g'), '***TOKEN***');
      res.status(500).json({ success: false, error: safeError });
    }
  });

  // Linux Mint Installation Script with dynamic origin injection
  app.get('/install-linux-mint.sh', async (req, res) => {
    try {
      const fs = await import('fs/promises');
      const scriptPath = path.join(__dirname, 'public', 'install-linux-mint.sh');
      let scriptContent = await fs.readFile(scriptPath, 'utf-8');
      
      const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
      const host = req.headers.host || 'localhost:3000';
      const currentOrigin = `${proto}://${host}`;

      scriptContent = scriptContent.replace(
        /DEFAULT_URL="[^"]*"/,
        `DEFAULT_URL="${currentOrigin}"`
      );

      res.setHeader('Content-Type', 'text/x-shellscript; charset=utf-8');
      res.setHeader('Content-Disposition', 'inline; filename="install-linux-mint.sh"');
      res.send(scriptContent);
    } catch (e: any) {
      res.status(500).send(`echo "Error generating Linux Mint installer: ${e.message}"`);
    }
  });

  // Linux Mint Desktop Entry Launcher with dynamic origin injection
  app.get('/platnumz-scoreboard.desktop', async (req, res) => {
    try {
      const fs = await import('fs/promises');
      const desktopPath = path.join(__dirname, 'public', 'platnumz-scoreboard.desktop');
      let desktopContent = await fs.readFile(desktopPath, 'utf-8');

      const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
      const host = req.headers.host || 'localhost:3000';
      const currentOrigin = `${proto}://${host}`;

      desktopContent = desktopContent.replace(
        /https:\/\/ais-dev-yxnie2e36phjg3qeo7atdj-703565137561\.europe-west2\.run\.app/g,
        currentOrigin
      );

      res.setHeader('Content-Type', 'application/x-desktop; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="platnumz-scoreboard.desktop"');
      res.send(desktopContent);
    } catch (e: any) {
      res.status(500).send(`Error generating desktop entry: ${e.message}`);
    }
  });

  // Export files as text payload API
  app.get('/api/repo-files', async (_req, res) => {
    try {
      const fs = await import('fs/promises');
      const repoPath = path.join(__dirname, 'repo_src');
      const indexContent = await fs.readFile(path.join(repoPath, 'index.html'), 'utf-8');
      const overlayContent = await fs.readFile(path.join(repoPath, 'overlay.html'), 'utf-8');
      const readmeContent = await fs.readFile(path.join(repoPath, 'README.md'), 'utf-8');
      let installScriptContent = '';
      try {
        installScriptContent = await fs.readFile(path.join(__dirname, 'public', 'install-linux-mint.sh'), 'utf-8');
      } catch (err) {}
      res.json({
        success: true,
        files: {
          'index.html': indexContent,
          'overlay.html': overlayContent,
          'README.md': readmeContent,
          'install-linux-mint.sh': installScriptContent
        }
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message });
    }
  });

  // Create shared HTTP + WebSocket Server on port 3000
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  const joinWsRoom = (ws: WebSocket, rawRoom: string) => {
    const cleanRoom = (rawRoom || 'platnumz-live-match').trim().slice(0, 80) || 'platnumz-live-match';
    const prevRoom = wsClientRoom.get(ws);
    if (prevRoom && prevRoom !== cleanRoom) {
      wsRoomClients.get(prevRoom)?.delete(ws);
    }
    if (!wsRoomClients.has(cleanRoom)) {
      wsRoomClients.set(cleanRoom, new Set());
    }
    wsRoomClients.get(cleanRoom)!.add(ws);
    wsClientRoom.set(ws, cleanRoom);

    const currentState = roomStates.get(cleanRoom) || roomStates.get('platnumz-live-match');
    if (currentState && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify({ type: 'state', room: cleanRoom, state: currentState }));
      } catch (err) {}
    }
  };

  wss.on('connection', (ws, req) => {
    (ws as any).isAlive = true;
    ws.on('pong', () => {
      (ws as any).isAlive = true;
    });

    try {
      const reqUrl = new URL(req.url || '/ws', `http://${req.headers.host || 'localhost:3000'}`);
      const initialRoom = reqUrl.searchParams.get('room') || 'platnumz-live-match';
      joinWsRoom(ws, initialRoom);
    } catch {
      joinWsRoom(ws, 'platnumz-live-match');
    }

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (!msg || typeof msg !== 'object') return;
        if (msg.type === 'join' && typeof msg.room === 'string') {
          joinWsRoom(ws, msg.room);
        } else if (msg.type === 'state' && msg.state && typeof msg.state === 'object') {
          const targetRoom =
            (typeof msg.room === 'string' && msg.room) ||
            wsClientRoom.get(ws) ||
            msg.state.room ||
            'platnumz-live-match';
          applyRoomUpdate(targetRoom, msg.state, ws);
        } else if (msg.type === 'ping') {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
          }
        }
      } catch (e) {}
    });

    ws.on('close', () => {
      const room = wsClientRoom.get(ws);
      if (room) {
        wsRoomClients.get(room)?.delete(ws);
      }
    });
  });

  // Periodic WebSocket heartbeat to detect silent mobile/Wi-Fi disconnects
  const wsHeartbeat = setInterval(() => {
    wss.clients.forEach((ws) => {
      if ((ws as any).isAlive === false) {
        ws.terminate();
        return;
      }
      (ws as any).isAlive = false;
      try {
        ws.ping();
      } catch (e) {}
    });
  }, 20000);

  wss.on('close', () => {
    clearInterval(wsHeartbeat);
  });

  // Mount Vite dev server with HMR disabled (disabled in AI Studio environment)
  const vite = await createViteServer({
    server: {
      middlewareMode: true,
      hmr: false,
    },
    appType: 'spa',
  });
  app.use(vite.middlewares);

  const port = 3000;
  server.listen(port, '0.0.0.0', () => {
    console.log(`Server running at http://0.0.0.0:${port} (HTTP + WebSocket /ws)`);
  });
}

startServer();
