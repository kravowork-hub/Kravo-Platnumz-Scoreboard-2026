import type { IncomingMessage, ServerResponse } from 'http';
import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import {
  SLUG_REGEX,
  THEME_COLOR_MAP,
  applyRoomUpdate,
  buildDefaultRoomState,
  checkRateLimit,
  clearFailedAttempts,
  extractBearerToken,
  getEnvAdminPasscode,
  hashPasscode,
  hasPersistentStorage,
  loadAccountsStore,
  normalizeTheme,
  recordFailedAttempt,
  sanitizeSlug,
  saveAccountsStore,
  signAuthToken,
  toSafeAccount,
  verifyAdminPasscode,
  verifyAuthToken,
  verifyPasscodeHash,
  type ManagedAccountRecord
} from './_store.js';

type VercelRequest = IncomingMessage & {
  query?: Record<string, string | string[] | undefined>;
  body?: any;
  headers: IncomingMessage['headers'];
};

function sendJson(res: ServerResponse, statusCode: number, payload: unknown) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req: VercelRequest): Promise<Record<string, any>> {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body as Record<string, any>;
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    try {
      return JSON.parse(req.body) as Record<string, any>;
    } catch {
      return {};
    }
  }
  const buffers: Buffer[] = [];
  for await (const chunk of req) {
    buffers.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(buffers).toString('utf-8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, any>;
  } catch {
    return {};
  }
}

function applySameOriginCors(req: VercelRequest, res: ServerResponse, isPublicEndpoint: boolean) {
  if (isPublicEndpoint) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
    return;
  }

  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
  const fwdHost = req.headers['x-forwarded-host'] || req.headers.host;
  const expectedHost = Array.isArray(fwdHost) ? fwdHost[0] : fwdHost;
  if (origin && expectedHost) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === expectedHost) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
      }
    } catch {
      // Ignore malformed origin header
    }
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
}

function getClientIp(req: VercelRequest): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  if (Array.isArray(fwd) && fwd[0]) {
    return fwd[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

export default async function handler(req: VercelRequest, res: ServerResponse) {
  const rawUrl = req.url || '/';
  const parsedUrl = new URL(rawUrl, 'http://localhost');
  let pathname = parsedUrl.pathname.replace(/\/+$/, '') || '/';
  const routeOverride = parsedUrl.searchParams.get('__route') || (typeof req.query?.__route === 'string' ? req.query.__route : '');
  if ((pathname === '/api/portal' || pathname === '/') && routeOverride) {
    pathname = `/api/${routeOverride.replace(/^\/+/, '').replace(/\/+$/, '')}`;
  }
  const method = (req.method || 'GET').toUpperCase();

  const isFirebaseConfig = pathname === '/api/firebase-config';
  applySameOriginCors(req, res, isFirebaseConfig);

  if (method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  try {
    // Public Firebase web config for standalone overlay.html
    if (method === 'GET' && isFirebaseConfig) {
      try {
        const configPath = path.join(process.cwd(), 'firebase-applet-config.json');
        const raw = await fs.readFile(configPath, 'utf-8');
        const cfg = JSON.parse(raw);
        return sendJson(res, 200, {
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
      } catch {
        return sendJson(res, 500, { success: false, error: 'Firebase configuration unavailable' });
      }
    }

    const store = await loadAccountsStore();
    const bearer = extractBearerToken(req.headers.authorization);

    // ==========================================================
    // ADMIN HUB ROUTES (/api/admin/*)
    // ==========================================================
    if (method === 'GET' && pathname === '/api/admin/status') {
      const envConfigured = Boolean(getEnvAdminPasscode());
      const configured = envConfigured || Boolean(store.adminPasscodeHash);
      const verified = verifyAuthToken(bearer);
      const unlocked = Boolean(verified && verified.role === 'admin');
      return sendJson(res, 200, {
        success: true,
        configured,
        envConfigured,
        unlocked,
        persistentStorage: hasPersistentStorage(),
        platform: 'vercel'
      });
    }

    if (method === 'POST' && pathname === '/api/admin/claim') {
      if (getEnvAdminPasscode()) {
        return sendJson(res, 409, {
          success: false,
          error: 'Admin passcode is configured via server environment secret.'
        });
      }
      if (store.adminPasscodeHash) {
        return sendJson(res, 409, {
          success: false,
          error: 'Admin Hub passcode has already been claimed. Enter the passcode to unlock.'
        });
      }
      const body = await readJsonBody(req);
      const passcode = typeof body.passcode === 'string' ? body.passcode.trim() : '';
      if (passcode.length < 4 || passcode.length > 64) {
        return sendJson(res, 400, {
          success: false,
          error: 'Admin passcode must be between 4 and 64 characters.'
        });
      }
      store.adminPasscodeHash = hashPasscode(passcode);
      await saveAccountsStore(store);
      const token = signAuthToken({ role: 'admin' });
      return sendJson(res, 200, { success: true, token });
    }

    if (method === 'POST' && pathname === '/api/admin/unlock') {
      const rateKey = `admin:${getClientIp(req)}`;
      const limit = checkRateLimit(rateKey);
      if (!limit.allowed) {
        return sendJson(res, 429, {
          success: false,
          error: `Too many failed attempts. Try again in ${limit.retryAfterSec}s.`
        });
      }
      const envConfigured = Boolean(getEnvAdminPasscode());
      if (!envConfigured && !store.adminPasscodeHash) {
        return sendJson(res, 400, {
          success: false,
          error: 'Admin Hub passcode has not been set up yet.'
        });
      }
      const body = await readJsonBody(req);
      const passcode = typeof body.passcode === 'string' ? body.passcode.trim() : '';
      if (!passcode || !verifyAdminPasscode(passcode, store)) {
        recordFailedAttempt(rateKey);
        return sendJson(res, 401, { success: false, error: 'Incorrect admin passcode.' });
      }
      clearFailedAttempts(rateKey);
      const token = signAuthToken({ role: 'admin' });
      return sendJson(res, 200, { success: true, token });
    }

    if (method === 'POST' && pathname === '/api/admin/change-passcode') {
      const verified = verifyAuthToken(bearer);
      if (!verified || verified.role !== 'admin') {
        return sendJson(res, 401, { success: false, error: 'Admin authorization required.' });
      }
      if (getEnvAdminPasscode()) {
        return sendJson(res, 400, {
          success: false,
          error: 'Admin passcode is managed by the ADMIN_PASSCODE environment secret.'
        });
      }
      const body = await readJsonBody(req);
      const currentPasscode = typeof body.currentPasscode === 'string' ? body.currentPasscode.trim() : '';
      const newPasscode = typeof body.newPasscode === 'string' ? body.newPasscode.trim() : '';
      if (!currentPasscode || !verifyAdminPasscode(currentPasscode, store)) {
        return sendJson(res, 401, { success: false, error: 'Current admin passcode is incorrect.' });
      }
      if (newPasscode.length < 4 || newPasscode.length > 64) {
        return sendJson(res, 400, { success: false, error: 'New passcode must be between 4 and 64 characters.' });
      }
      store.adminPasscodeHash = hashPasscode(newPasscode);
      await saveAccountsStore(store);
      return sendJson(res, 200, { success: true });
    }

    if (method === 'GET' && pathname === '/api/admin/accounts') {
      const verified = verifyAuthToken(bearer);
      if (!verified || verified.role !== 'admin') {
        return sendJson(res, 401, { success: false, error: 'Admin authorization required.' });
      }
      const list = Object.values(store.accounts)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map(toSafeAccount);
      return sendJson(res, 200, { success: true, accounts: list });
    }

    if (method === 'POST' && pathname === '/api/admin/accounts') {
      const verified = verifyAuthToken(bearer);
      if (!verified || verified.role !== 'admin') {
        return sendJson(res, 401, { success: false, error: 'Admin authorization required.' });
      }
      const body = await readJsonBody(req);
      const rawName = typeof body.displayName === 'string' ? body.displayName.trim().slice(0, 80) : '';
      const slug = sanitizeSlug(body.slug);
      const passcode = typeof body.passcode === 'string' ? body.passcode.trim() : '';
      const rawBrand = typeof body.brandName === 'string' ? body.brandName.trim().slice(0, 80) : '';
      const rawVenue = typeof body.defaultVenue === 'string' ? body.defaultVenue.trim().slice(0, 100) : '';
      const overlayTheme = normalizeTheme(body.overlayTheme);

      if (!rawName) {
        return sendJson(res, 400, { success: false, error: 'Person / Account name is required.' });
      }
      if (!SLUG_REGEX.test(slug)) {
        return sendJson(res, 400, {
          success: false,
          error: 'URL slug must be 2–48 characters using lowercase letters, numbers, hyphens, or underscores.'
        });
      }
      if (slug === 'platnumz-live-match') {
        return sendJson(res, 400, {
          success: false,
          error: 'This slug is reserved for the public default scoreboard. Choose a unique slug.'
        });
      }
      if (store.accounts[slug]) {
        return sendJson(res, 409, {
          success: false,
          error: `An account with URL "/u/${slug}" already exists.`
        });
      }
      if (passcode.length < 4 || passcode.length > 64) {
        return sendJson(res, 400, {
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

      store.accounts[slug] = record;
      await saveAccountsStore(store);
      await applyRoomUpdate(
        slug,
        buildDefaultRoomState(slug, { brand: brandName, venue: defaultVenue, overlayTheme })
      );

      return sendJson(res, 201, { success: true, account: toSafeAccount(record) });
    }

    const adminAccPassMatch = pathname.match(/^\/api\/admin\/accounts\/([^/]+)\/passcode$/);
    if (method === 'PATCH' && adminAccPassMatch) {
      const verified = verifyAuthToken(bearer);
      if (!verified || verified.role !== 'admin') {
        return sendJson(res, 401, { success: false, error: 'Admin authorization required.' });
      }
      const slug = sanitizeSlug(decodeURIComponent(adminAccPassMatch[1]));
      const acc = store.accounts[slug];
      if (!acc) {
        return sendJson(res, 404, { success: false, error: 'Account not found.' });
      }
      const body = await readJsonBody(req);
      const passcode = typeof body.passcode === 'string' ? body.passcode.trim() : '';
      if (passcode.length < 4 || passcode.length > 64) {
        return sendJson(res, 400, { success: false, error: 'New passcode must be between 4 and 64 characters.' });
      }
      acc.passcodeHash = hashPasscode(passcode);
      acc.updatedAt = new Date().toISOString();
      await saveAccountsStore(store);
      return sendJson(res, 200, { success: true, account: toSafeAccount(acc) });
    }

    const adminAccStatusMatch = pathname.match(/^\/api\/admin\/accounts\/([^/]+)\/status$/);
    if (method === 'PATCH' && adminAccStatusMatch) {
      const verified = verifyAuthToken(bearer);
      if (!verified || verified.role !== 'admin') {
        return sendJson(res, 401, { success: false, error: 'Admin authorization required.' });
      }
      const slug = sanitizeSlug(decodeURIComponent(adminAccStatusMatch[1]));
      const acc = store.accounts[slug];
      if (!acc) {
        return sendJson(res, 404, { success: false, error: 'Account not found.' });
      }
      const body = await readJsonBody(req);
      const status = body.status === 'revoked' ? 'revoked' : 'active';
      const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 200) : '';
      acc.status = status;
      acc.revokedAt = status === 'revoked' ? new Date().toISOString() : '';
      acc.revokedReason = status === 'revoked' ? (reason || 'Access revoked by administrator') : '';
      acc.updatedAt = new Date().toISOString();
      await saveAccountsStore(store);
      return sendJson(res, 200, { success: true, account: toSafeAccount(acc) });
    }

    const adminAccDeleteMatch = pathname.match(/^\/api\/admin\/accounts\/([^/]+)$/);
    if (method === 'DELETE' && adminAccDeleteMatch) {
      const verified = verifyAuthToken(bearer);
      if (!verified || verified.role !== 'admin') {
        return sendJson(res, 401, { success: false, error: 'Admin authorization required.' });
      }
      const slug = sanitizeSlug(decodeURIComponent(adminAccDeleteMatch[1]));
      if (!store.accounts[slug]) {
        return sendJson(res, 404, { success: false, error: 'Account not found.' });
      }
      delete store.accounts[slug];
      await saveAccountsStore(store);
      return sendJson(res, 200, { success: true });
    }

    // ==========================================================
    // INDIVIDUAL ACCOUNT URL PORTAL ROUTES (/api/accounts/:slug/*)
    // ==========================================================
    const accInfoMatch = pathname.match(/^\/api\/accounts\/([^/]+)\/info$/);
    if (method === 'GET' && accInfoMatch) {
      const slug = sanitizeSlug(decodeURIComponent(accInfoMatch[1]));
      const acc = store.accounts[slug];
      if (!acc) {
        return sendJson(res, 404, { success: false, error: 'Account URL not found.' });
      }
      return sendJson(res, 200, { success: true, account: toSafeAccount(acc) });
    }

    const accUnlockMatch = pathname.match(/^\/api\/accounts\/([^/]+)\/unlock$/);
    if (method === 'POST' && accUnlockMatch) {
      const slug = sanitizeSlug(decodeURIComponent(accUnlockMatch[1]));
      const acc = store.accounts[slug];
      if (!acc) {
        return sendJson(res, 404, { success: false, error: 'Account URL not found.' });
      }
      if (acc.status === 'revoked') {
        return sendJson(res, 403, {
          success: false,
          error: acc.revokedReason
            ? `Access suspended: ${acc.revokedReason}`
            : 'This account has been revoked by the administrator.'
        });
      }
      const rateKey = `acc:${slug}:${getClientIp(req)}`;
      const limit = checkRateLimit(rateKey);
      if (!limit.allowed) {
        return sendJson(res, 429, {
          success: false,
          error: `Too many failed attempts. Try again in ${limit.retryAfterSec}s.`
        });
      }
      const body = await readJsonBody(req);
      const passcode = typeof body.passcode === 'string' ? body.passcode.trim() : '';
      if (!passcode || !verifyPasscodeHash(passcode, acc.passcodeHash)) {
        recordFailedAttempt(rateKey);
        return sendJson(res, 401, { success: false, error: 'Invalid passcode for this account.' });
      }
      clearFailedAttempts(rateKey);
      const token = signAuthToken({ role: 'account', slug });
      return sendJson(res, 200, { success: true, token, account: toSafeAccount(acc) });
    }

    const accBrandMatch = pathname.match(/^\/api\/accounts\/([^/]+)\/branding$/);
    if (method === 'PATCH' && accBrandMatch) {
      const slug = sanitizeSlug(decodeURIComponent(accBrandMatch[1]));
      const acc = store.accounts[slug];
      if (!acc) {
        return sendJson(res, 404, { success: false, error: 'Account not found.' });
      }
      const verified = verifyAuthToken(bearer);
      const isAuthorized =
        verified && (verified.role === 'admin' || (verified.role === 'account' && verified.slug === slug));
      if (!isAuthorized) {
        return sendJson(res, 401, { success: false, error: 'Valid passcode session required.' });
      }
      if (acc.status === 'revoked' && verified.role !== 'admin') {
        return sendJson(res, 403, { success: false, error: 'Account access has been revoked.' });
      }
      const body = await readJsonBody(req);
      if (typeof body.brandName === 'string') {
        acc.brandName = body.brandName.trim().slice(0, 80) || acc.displayName.toUpperCase();
      }
      if (typeof body.defaultVenue === 'string') {
        acc.defaultVenue = body.defaultVenue.trim().slice(0, 100);
      }
      if (body.overlayTheme) {
        const nextTheme = normalizeTheme(body.overlayTheme);
        acc.overlayTheme = nextTheme;
        acc.themeColor = THEME_COLOR_MAP[nextTheme];
      }
      acc.updatedAt = new Date().toISOString();
      await saveAccountsStore(store);
      return sendJson(res, 200, { success: true, account: toSafeAccount(acc) });
    }

    return sendJson(res, 404, { success: false, error: `Route not found: ${method} ${pathname}` });
  } catch (err: any) {
    return sendJson(res, 500, {
      success: false,
      error: err?.message || 'Internal server error'
    });
  }
}
