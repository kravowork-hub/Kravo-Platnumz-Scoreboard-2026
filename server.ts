import express from 'express';
import http from 'http';
import crypto from 'crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import { exec } from 'child_process';
import util from 'util';

const execAsync = util.promisify(exec);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

interface ManagedAccountRecord {
  id: string;
  slug: string;
  displayName: string;
  brandName: string;
  defaultVenue: string;
  themeColor: string;
  overlayTheme: 'royal' | 'carbon' | 'emerald' | 'crimson';
  passcodeHash: string;
  status: 'active' | 'revoked';
  revokedAt?: string;
  revokedReason?: string;
  createdAt: string;
  updatedAt: string;
}

interface AccountsStoreData {
  adminPasscodeHash?: string;
  accounts: Record<string, ManagedAccountRecord>;
}

const SLUG_REGEX = /^[a-z0-9][a-z0-9_-]{1,47}$/;
const THEME_COLOR_MAP: Record<'royal' | 'carbon' | 'emerald' | 'crimson', string> = {
  royal: '#0066f6',
  carbon: '#334155',
  emerald: '#10b981',
  crimson: '#ef4444'
};

function hashPasscode(passcode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPasscodeHash(passcode: string, stored: string): boolean {
  if (!stored || !stored.includes(':')) return false;
  const [salt, hashHex] = stored.split(':');
  if (!salt || !hashHex) return false;
  try {
    const derived = crypto.scryptSync(passcode, salt, 64);
    const storedBuf = Buffer.from(hashHex, 'hex');
    if (derived.length !== storedBuf.length) return false;
    return crypto.timingSafeEqual(derived, storedBuf);
  } catch {
    return false;
  }
}

function timingSafeCompareStrings(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function normalizeTheme(raw: unknown): 'royal' | 'carbon' | 'emerald' | 'crimson' {
  if (raw === 'carbon' || raw === 'emerald' || raw === 'crimson') return raw;
  return 'royal';
}

function sanitizeSlug(raw: unknown): string {
  return String(raw || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 48);
}

function toSafeAccount(acc: ManagedAccountRecord) {
  return {
    id: acc.id,
    slug: acc.slug,
    displayName: acc.displayName,
    brandName: acc.brandName,
    defaultVenue: acc.defaultVenue,
    themeColor: acc.themeColor,
    overlayTheme: acc.overlayTheme,
    status: acc.status,
    revokedAt: acc.revokedAt || '',
    revokedReason: acc.revokedReason || '',
    createdAt: acc.createdAt,
    updatedAt: acc.updatedAt,
    controllerPath: `/u/${acc.slug}`,
    overlayPath: `/overlay.html?room=${acc.slug}`
  };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json());
  app.use(express.text({ type: 'text/plain' }));

  // Ephemeral HMAC signing secret (process.env.SESSION_SECRET or in-memory randomBytes fallback)
  const AUTH_TOKEN_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

  interface SignedTokenPayload {
    role: 'admin' | 'account';
    slug?: string;
    iat: number;
    exp: number;
  }

  const signAuthToken = (payload: Omit<SignedTokenPayload, 'iat' | 'exp'>, ttlMs = 24 * 60 * 60 * 1000): string => {
    const now = Date.now();
    const fullPayload: SignedTokenPayload = { ...payload, iat: now, exp: now + ttlMs };
    const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
    const sig = crypto.createHmac('sha256', AUTH_TOKEN_SECRET).update(encoded).digest('base64url');
    return `${encoded}.${sig}`;
  };

  const verifyAuthToken = (token: string | null | undefined): SignedTokenPayload | null => {
    if (!token || typeof token !== 'string') return null;
    const dotIdx = token.indexOf('.');
    if (dotIdx <= 0) return null;
    const encoded = token.slice(0, dotIdx);
    const sig = token.slice(dotIdx + 1);
    if (!encoded || !sig) return null;
    try {
      const expectedSig = crypto.createHmac('sha256', AUTH_TOKEN_SECRET).update(encoded).digest('base64url');
      const sigBuf = Buffer.from(sig);
      const expBuf = Buffer.from(expectedSig);
      if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
        return null;
      }
      const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SignedTokenPayload;
      if (!parsed || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
        return null;
      }
      if (parsed.role !== 'admin' && parsed.role !== 'account') return null;
      return parsed;
    } catch {
      return null;
    }
  };

  const extractBearerToken = (req: express.Request): string | null => {
    const authHeader = req.headers.authorization;
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      return authHeader.slice(7).trim();
    }
    return null;
  };

  // Comprehensive CORS headers ONLY for public OBS overlay & sync routes (never wildcard on /api/admin or /api/accounts)
  app.use((req, res, next) => {
    if (req.path.startsWith('/api/admin') || req.path.startsWith('/api/accounts')) {
      const origin = req.headers.origin;
      const host = req.headers['x-forwarded-host'] || req.headers.host;
      if (origin && host) {
        try {
          const originHost = new URL(origin).host;
          const expectedHost = Array.isArray(host) ? host[0] : host;
          if (originHost === expectedHost) {
            res.setHeader('Access-Control-Allow-Origin', origin);
            res.setHeader('Vary', 'Origin');
          }
        } catch {}
      }
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
      if (req.method === 'OPTIONS') {
        return res.sendStatus(204);
      }
      return next();
    }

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
  app.get('/registerSW.js', async (_req, res) => {
    try {
      const fs = await import('fs/promises');
      let filePath = path.join(__dirname, 'dev-dist', 'registerSW.js');
      try {
        await fs.access(filePath);
      } catch {
        filePath = path.join(__dirname, 'dist', 'registerSW.js');
        await fs.access(filePath);
      }
      const content = await fs.readFile(filePath, 'utf-8');
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      return res.send(content);
    } catch {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      return res.send('// PWA registration handled via virtual:pwa-register\n');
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
      matchFormat: 'race',
      flag1: '🇿🇼',
      flag2: '🇿🇼',
      tournament: 'CHALLENGE MATCH',
      stage: '',
      showStage: false,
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

  // Persistent Server-Side Account & Admin Passcode Hash Store (.accounts-store.json)
  const ACCOUNTS_FILE = path.join(__dirname, '.accounts-store.json');
  const accountsStore: AccountsStoreData = {
    adminPasscodeHash: undefined,
    accounts: {}
  };

  try {
    const fs = await import('fs/promises');
    const rawAcc = await fs.readFile(ACCOUNTS_FILE, 'utf-8');
    const parsedAcc = JSON.parse(rawAcc);
    if (parsedAcc && typeof parsedAcc === 'object') {
      if (typeof parsedAcc.adminPasscodeHash === 'string' && parsedAcc.adminPasscodeHash.includes(':')) {
        accountsStore.adminPasscodeHash = parsedAcc.adminPasscodeHash;
      }
      if (parsedAcc.accounts && typeof parsedAcc.accounts === 'object') {
        Object.entries(parsedAcc.accounts).forEach(([k, v]: [string, any]) => {
          const cleanSlug = sanitizeSlug(k);
          if (cleanSlug && v && typeof v === 'object' && typeof v.passcodeHash === 'string') {
            accountsStore.accounts[cleanSlug] = {
              id: String(v.id || crypto.randomUUID()),
              slug: cleanSlug,
              displayName: String(v.displayName || cleanSlug).slice(0, 80),
              brandName: String(v.brandName || cleanSlug.toUpperCase()).slice(0, 80),
              defaultVenue: String(v.defaultVenue || 'HARARE, ZIMBABWE').slice(0, 100),
              themeColor: String(v.themeColor || '#0066f6').slice(0, 20),
              overlayTheme: normalizeTheme(v.overlayTheme),
              passcodeHash: String(v.passcodeHash),
              status: v.status === 'revoked' ? 'revoked' : 'active',
              revokedAt: v.revokedAt ? String(v.revokedAt) : '',
              revokedReason: v.revokedReason ? String(v.revokedReason).slice(0, 200) : '',
              createdAt: String(v.createdAt || new Date().toISOString()),
              updatedAt: String(v.updatedAt || new Date().toISOString())
            };
          }
        });
      }
    }
  } catch {
    // Store not initialized yet — first-run claim UI will handle admin setup
  }

  let persistAccountsPromise: Promise<void> = Promise.resolve();
  const persistAccountsStore = async () => {
    const snapshot = JSON.stringify(accountsStore, null, 2);
    persistAccountsPromise = persistAccountsPromise.then(async () => {
      try {
        const fs = await import('fs/promises');
        await fs.writeFile(ACCOUNTS_FILE, snapshot, { encoding: 'utf-8', mode: 0o600 });
      } catch (err) {
        console.error('Failed to persist accounts store:', err);
      }
    });
    await persistAccountsPromise;
  };

  // In-memory brute-force throttle for unlock endpoints
  const failedAttempts = new Map<string, { count: number; resetAt: number }>();
  const checkRateLimit = (key: string): { allowed: boolean; retryAfterSec?: number } => {
    const now = Date.now();
    const rec = failedAttempts.get(key);
    if (!rec || now > rec.resetAt) {
      return { allowed: true };
    }
    if (rec.count >= 10) {
      return { allowed: false, retryAfterSec: Math.ceil((rec.resetAt - now) / 1000) };
    }
    return { allowed: true };
  };
  const recordFailedAttempt = (key: string) => {
    const now = Date.now();
    const rec = failedAttempts.get(key);
    if (!rec || now > rec.resetAt) {
      failedAttempts.set(key, { count: 1, resetAt: now + 5 * 60 * 1000 });
    } else {
      rec.count += 1;
    }
  };
  const clearFailedAttempts = (key: string) => {
    failedAttempts.delete(key);
  };

  const getEnvAdminPasscode = (): string => {
    const raw = process.env.ADMIN_PASSCODE;
    return typeof raw === 'string' ? raw.trim() : '';
  };

  const verifyAdminPasscode = (candidate: string): boolean => {
    const envPass = getEnvAdminPasscode();
    if (envPass) {
      return timingSafeCompareStrings(candidate, envPass);
    }
    if (accountsStore.adminPasscodeHash) {
      return verifyPasscodeHash(candidate, accountsStore.adminPasscodeHash);
    }
    return false;
  };

  const requireAdminAuth = (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const token = extractBearerToken(req);
    const verified = verifyAuthToken(token);
    if (!verified || verified.role !== 'admin') {
      return res.status(401).json({ success: false, error: 'Admin authorization required.' });
    }
    (req as any).auth = verified;
    next();
  };

  // ==========================================================
  // ADMIN HUB AUTH & ACCOUNT PROVISIONING ROUTES
  // ==========================================================
  app.get('/api/admin/status', (req, res) => {
    const envConfigured = Boolean(getEnvAdminPasscode());
    const configured = envConfigured || Boolean(accountsStore.adminPasscodeHash);
    const token = extractBearerToken(req);
    const verified = verifyAuthToken(token);
    const unlocked = Boolean(verified && verified.role === 'admin');
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      success: true,
      configured,
      envConfigured,
      unlocked,
      persistentStorage: true,
      platform: 'node'
    });
  });

  app.post('/api/admin/claim', async (req, res) => {
    const envPass = getEnvAdminPasscode();
    if (envPass) {
      return res.status(409).json({
        success: false,
        error: 'Admin passcode is configured via server environment secret.'
      });
    }
    if (accountsStore.adminPasscodeHash) {
      return res.status(409).json({
        success: false,
        error: 'Admin Hub passcode has already been claimed. Enter the passcode to unlock.'
      });
    }
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (passcode.length < 4 || passcode.length > 64) {
      return res.status(400).json({
        success: false,
        error: 'Admin passcode must be between 4 and 64 characters.'
      });
    }
    accountsStore.adminPasscodeHash = hashPasscode(passcode);
    await persistAccountsStore();
    const token = signAuthToken({ role: 'admin' });
    res.json({ success: true, token });
  });

  app.post('/api/admin/unlock', (req, res) => {
    const ip = req.ip || 'unknown';
    const rateKey = `admin:${ip}`;
    const limit = checkRateLimit(rateKey);
    if (!limit.allowed) {
      return res.status(429).json({
        success: false,
        error: `Too many failed attempts. Try again in ${limit.retryAfterSec}s.`
      });
    }
    const envConfigured = Boolean(getEnvAdminPasscode());
    if (!envConfigured && !accountsStore.adminPasscodeHash) {
      return res.status(400).json({
        success: false,
        error: 'Admin Hub passcode has not been set up yet.'
      });
    }
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (!passcode || !verifyAdminPasscode(passcode)) {
      recordFailedAttempt(rateKey);
      return res.status(401).json({ success: false, error: 'Incorrect admin passcode.' });
    }
    clearFailedAttempts(rateKey);
    const token = signAuthToken({ role: 'admin' });
    res.json({ success: true, token });
  });

  app.post('/api/admin/change-passcode', requireAdminAuth, async (req, res) => {
    if (getEnvAdminPasscode()) {
      return res.status(400).json({
        success: false,
        error: 'Admin passcode is managed by the ADMIN_PASSCODE environment secret.'
      });
    }
    const currentPasscode = typeof req.body?.currentPasscode === 'string' ? req.body.currentPasscode.trim() : '';
    const newPasscode = typeof req.body?.newPasscode === 'string' ? req.body.newPasscode.trim() : '';
    if (!currentPasscode || !verifyAdminPasscode(currentPasscode)) {
      return res.status(401).json({ success: false, error: 'Current admin passcode is incorrect.' });
    }
    if (newPasscode.length < 4 || newPasscode.length > 64) {
      return res.status(400).json({ success: false, error: 'New passcode must be between 4 and 64 characters.' });
    }
    accountsStore.adminPasscodeHash = hashPasscode(newPasscode);
    await persistAccountsStore();
    res.json({ success: true });
  });

  app.get('/api/admin/accounts', requireAdminAuth, (_req, res) => {
    const list = Object.values(accountsStore.accounts)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(toSafeAccount);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ success: true, accounts: list });
  });

  app.post('/api/admin/accounts', requireAdminAuth, async (req, res) => {
    const rawName = typeof req.body?.displayName === 'string' ? req.body.displayName.trim().slice(0, 80) : '';
    const slug = sanitizeSlug(req.body?.slug);
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    const rawBrand = typeof req.body?.brandName === 'string' ? req.body.brandName.trim().slice(0, 80) : '';
    const rawVenue = typeof req.body?.defaultVenue === 'string' ? req.body.defaultVenue.trim().slice(0, 100) : '';
    const overlayTheme = normalizeTheme(req.body?.overlayTheme);

    if (!rawName) {
      return res.status(400).json({ success: false, error: 'Person / Account name is required.' });
    }
    if (!SLUG_REGEX.test(slug)) {
      return res.status(400).json({
        success: false,
        error: 'URL slug must be 2–48 characters using lowercase letters, numbers, hyphens, or underscores.'
      });
    }
    if (slug === 'platnumz-live-match') {
      return res.status(400).json({
        success: false,
        error: 'This slug is reserved for the public default scoreboard. Choose a unique slug.'
      });
    }
    if (accountsStore.accounts[slug]) {
      return res.status(409).json({
        success: false,
        error: `An account with URL "/u/${slug}" already exists.`
      });
    }
    if (passcode.length < 4 || passcode.length > 64) {
      return res.status(400).json({
        success: false,
        error: 'Passcode must be between 4 and 64 characters.'
      });
    }

    const nowIso = new Date().toISOString();
    const brandName = rawBrand || rawName.toUpperCase();
    const defaultVenue = rawVenue || 'HARARE, ZIMBABWE';

    const record: ManagedAccountRecord = {
      id: crypto.randomUUID(),
      slug,
      displayName: rawName,
      brandName,
      defaultVenue,
      themeColor: THEME_COLOR_MAP[overlayTheme],
      overlayTheme,
      passcodeHash: hashPasscode(passcode),
      status: 'active',
      revokedAt: '',
      revokedReason: '',
      createdAt: nowIso,
      updatedAt: nowIso
    };

    accountsStore.accounts[slug] = record;
    await persistAccountsStore();

    // Initialize isolated room state if not already present
    if (!roomStates.has(slug)) {
      roomStates.set(slug, {
        name1: 'PLAYER 1',
        name2: 'PLAYER 2',
        nameBold1: true,
        nameBold2: true,
        score1: 0,
        score2: 0,
        br1: 0,
        br2: 0,
        appleRed1: 0,
        appleGreen1: 0,
        appleRed2: 0,
        appleGreen2: 0,
        raceTo: 5,
        matchFormat: 'race',
        flag1: '🇿🇼',
        flag2: '🇿🇼',
        matchType: 'CHALLENGE MATCH',
        tournament: 'CHALLENGE MATCH',
        stage: '',
        showStage: false,
        venue: defaultVenue,
        pot: '$500',
        showPot: true,
        brand: brandName,
        room: slug,
        overlayPosition: 'bottom',
        overlayTheme,
        winnerBannerStyle: 'popup',
        activeShooter: 0,
        timeoutPlayer: 0,
        timeoutStartedAt: 0,
        timeoutDurationSec: 300,
        updatedAt: 1
      });
      persistStates();
    }

    res.status(201).json({ success: true, account: toSafeAccount(record) });
  });

  app.patch('/api/admin/accounts/:slug/passcode', requireAdminAuth, async (req, res) => {
    const slug = sanitizeSlug(req.params.slug);
    const acc = accountsStore.accounts[slug];
    if (!acc) {
      return res.status(404).json({ success: false, error: 'Account not found.' });
    }
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (passcode.length < 4 || passcode.length > 64) {
      return res.status(400).json({ success: false, error: 'New passcode must be between 4 and 64 characters.' });
    }
    acc.passcodeHash = hashPasscode(passcode);
    acc.updatedAt = new Date().toISOString();
    await persistAccountsStore();
    res.json({ success: true, account: toSafeAccount(acc) });
  });

  app.patch('/api/admin/accounts/:slug/status', requireAdminAuth, async (req, res) => {
    const slug = sanitizeSlug(req.params.slug);
    const acc = accountsStore.accounts[slug];
    if (!acc) {
      return res.status(404).json({ success: false, error: 'Account not found.' });
    }
    const status = req.body?.status === 'revoked' ? 'revoked' : 'active';
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 200) : '';
    acc.status = status;
    acc.revokedAt = status === 'revoked' ? new Date().toISOString() : '';
    acc.revokedReason = status === 'revoked' ? (reason || 'Access revoked by administrator') : '';
    acc.updatedAt = new Date().toISOString();
    await persistAccountsStore();
    res.json({ success: true, account: toSafeAccount(acc) });
  });

  app.delete('/api/admin/accounts/:slug', requireAdminAuth, async (req, res) => {
    const slug = sanitizeSlug(req.params.slug);
    if (!accountsStore.accounts[slug]) {
      return res.status(404).json({ success: false, error: 'Account not found.' });
    }
    delete accountsStore.accounts[slug];
    await persistAccountsStore();
    res.json({ success: true });
  });

  // ==========================================================
  // INDIVIDUAL ACCOUNT URL PORTAL ROUTES (/u/<slug>)
  // ==========================================================
  app.get('/api/accounts/:slug/info', (req, res) => {
    const slug = sanitizeSlug(req.params.slug);
    const acc = accountsStore.accounts[slug];
    if (!acc) {
      return res.status(404).json({ success: false, error: 'Account URL not found.' });
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ success: true, account: toSafeAccount(acc) });
  });

  app.post('/api/accounts/:slug/unlock', (req, res) => {
    const slug = sanitizeSlug(req.params.slug);
    const acc = accountsStore.accounts[slug];
    if (!acc) {
      return res.status(404).json({ success: false, error: 'Account URL not found.' });
    }
    if (acc.status === 'revoked') {
      return res.status(403).json({
        success: false,
        error: acc.revokedReason
          ? `Access suspended: ${acc.revokedReason}`
          : 'This account has been revoked by the administrator.'
      });
    }
    const ip = req.ip || 'unknown';
    const rateKey = `acc:${slug}:${ip}`;
    const limit = checkRateLimit(rateKey);
    if (!limit.allowed) {
      return res.status(429).json({
        success: false,
        error: `Too many failed attempts. Try again in ${limit.retryAfterSec}s.`
      });
    }
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (!passcode || !verifyPasscodeHash(passcode, acc.passcodeHash)) {
      recordFailedAttempt(rateKey);
      return res.status(401).json({ success: false, error: 'Invalid passcode for this account.' });
    }
    clearFailedAttempts(rateKey);
    const token = signAuthToken({ role: 'account', slug });
    res.json({ success: true, token, account: toSafeAccount(acc) });
  });

  app.patch('/api/accounts/:slug/branding', async (req, res) => {
    const slug = sanitizeSlug(req.params.slug);
    const acc = accountsStore.accounts[slug];
    if (!acc) {
      return res.status(404).json({ success: false, error: 'Account not found.' });
    }
    const verified = verifyAuthToken(extractBearerToken(req));
    const isAuthorized =
      verified &&
      (verified.role === 'admin' || (verified.role === 'account' && verified.slug === slug));
    if (!isAuthorized) {
      return res.status(401).json({ success: false, error: 'Valid passcode session required.' });
    }
    if (acc.status === 'revoked' && verified.role !== 'admin') {
      return res.status(403).json({ success: false, error: 'Account access has been revoked.' });
    }

    if (typeof req.body?.brandName === 'string') {
      acc.brandName = req.body.brandName.trim().slice(0, 80) || acc.displayName.toUpperCase();
    }
    if (typeof req.body?.defaultVenue === 'string') {
      acc.defaultVenue = req.body.defaultVenue.trim().slice(0, 100);
    }
    if (req.body?.overlayTheme) {
      const nextTheme = normalizeTheme(req.body.overlayTheme);
      acc.overlayTheme = nextTheme;
      acc.themeColor = THEME_COLOR_MAP[nextTheme];
    }
    acc.updatedAt = new Date().toISOString();
    await persistAccountsStore();
    res.json({ success: true, account: toSafeAccount(acc) });
  });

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

  const canWriteRoom = (roomSlug: string, bearerToken: string | null): { ok: boolean; status?: number; error?: string } => {
    const cleanSlug = sanitizeSlug(roomSlug);
    const managed = accountsStore.accounts[cleanSlug];
    if (!managed) return { ok: true };
    if (managed.status === 'revoked') {
      return { ok: false, status: 403, error: 'Account access has been revoked by administrator.' };
    }
    const verified = verifyAuthToken(bearerToken);
    if (verified && (verified.role === 'admin' || (verified.role === 'account' && verified.slug === cleanSlug))) {
      return { ok: true };
    }
    return { ok: false, status: 401, error: 'Passcode unlock required to update this account scoreboard.' };
  };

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
    const access = canWriteRoom(room, extractBearerToken(req));
    if (!access.ok) {
      return res.status(access.status || 403).json({ success: false, error: access.error });
    }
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
  const wsAuthTokens = new WeakMap<WebSocket, string>();

  const joinWsRoom = (ws: WebSocket, rawRoom: string, authToken?: string) => {
    const cleanRoom = (rawRoom || 'platnumz-live-match').trim().slice(0, 80) || 'platnumz-live-match';
    if (authToken) {
      wsAuthTokens.set(ws, authToken);
    }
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
          joinWsRoom(ws, msg.room, typeof msg.token === 'string' ? msg.token : undefined);
        } else if (msg.type === 'state' && msg.state && typeof msg.state === 'object') {
          const targetRoom =
            (typeof msg.room === 'string' && msg.room) ||
            wsClientRoom.get(ws) ||
            msg.state.room ||
            'platnumz-live-match';
          const token = typeof msg.token === 'string' ? msg.token : wsAuthTokens.get(ws) || null;
          if (!canWriteRoom(targetRoom, token).ok) {
            return;
          }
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
