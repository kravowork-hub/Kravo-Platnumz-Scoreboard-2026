import crypto from 'crypto';
import fs from 'fs/promises';

export type OverlayThemePreset = 'royal' | 'carbon' | 'emerald' | 'crimson';

export interface ManagedAccountRecord {
  id: string;
  slug: string;
  displayName: string;
  brandName: string;
  defaultVenue: string;
  themeColor: string;
  overlayTheme: OverlayThemePreset;
  passcodeHash: string;
  status: 'active' | 'revoked';
  revokedAt?: string;
  revokedReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AccountsStoreData {
  adminPasscodeHash?: string;
  accounts: Record<string, ManagedAccountRecord>;
}

export interface SignedTokenPayload {
  role: 'admin' | 'account';
  slug?: string;
  iat: number;
  exp: number;
}

export const SLUG_REGEX = /^[a-z0-9][a-z0-9_-]{1,47}$/;

export const THEME_COLOR_MAP: Record<OverlayThemePreset, string> = {
  royal: '#0066f6',
  carbon: '#334155',
  emerald: '#10b981',
  crimson: '#ef4444'
};

// Ephemeral HMAC signing secret (process.env.SESSION_SECRET or in-memory randomBytes fallback)
const AUTH_TOKEN_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

const TMP_ACCOUNTS_FILE = '/tmp/.platnumz-accounts-store.json';
const TMP_ROOMS_FILE = '/tmp/.platnumz-room-states.json';
const KV_ACCOUNTS_KEY = 'platnumz:accounts-store:v1';
const KV_ROOM_PREFIX = 'platnumz:room:v1:';

const memoryAccountsCache: AccountsStoreData = {
  adminPasscodeHash: undefined,
  accounts: {}
};
const memoryRoomStates = new Map<string, any>();
const failedAttempts = new Map<string, { count: number; resetAt: number }>();

function getKvConfig(): { url: string; token: string } | null {
  const url = (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '').trim().replace(/\/+$/, '');
  const token = (process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '').trim();
  if (url && token) {
    return { url, token };
  }
  return null;
}

export function hasPersistentStorage(): boolean {
  return Boolean(getKvConfig());
}

async function kvGetJson<T>(key: string): Promise<T | null> {
  const kv = getKvConfig();
  if (!kv) return null;
  try {
    const res = await fetch(`${kv.url}/get/${encodeURIComponent(key)}`, {
      headers: { Authorization: `Bearer ${kv.token}` },
      cache: 'no-store'
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { result?: string | null };
    if (!data || typeof data.result !== 'string' || !data.result) return null;
    return JSON.parse(data.result) as T;
  } catch {
    return null;
  }
}

async function kvSetJson(key: string, value: unknown): Promise<boolean> {
  const kv = getKvConfig();
  if (!kv) return false;
  try {
    const res = await fetch(kv.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${kv.token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(['SET', key, JSON.stringify(value)])
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function sanitizeSlug(raw: unknown): string {
  return String(raw || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 48);
}

export function normalizeTheme(raw: unknown): OverlayThemePreset {
  if (raw === 'carbon' || raw === 'emerald' || raw === 'crimson') return raw;
  return 'royal';
}

export function hashPasscode(passcode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPasscodeHash(passcode: string, stored: string): boolean {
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

export function timingSafeCompareStrings(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function getEnvAdminPasscode(): string {
  const raw = process.env.ADMIN_PASSCODE;
  return typeof raw === 'string' ? raw.trim() : '';
}

export function signAuthToken(payload: Omit<SignedTokenPayload, 'iat' | 'exp'>, ttlMs = 24 * 60 * 60 * 1000): string {
  const now = Date.now();
  const fullPayload: SignedTokenPayload = { ...payload, iat: now, exp: now + ttlMs };
  const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', AUTH_TOKEN_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyAuthToken(token: string | null | undefined): SignedTokenPayload | null {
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
}

export function extractBearerToken(authHeader: unknown): string | null {
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return null;
}

export function toSafeAccount(acc: ManagedAccountRecord) {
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

function hydrateAccountsStore(raw: unknown): AccountsStoreData {
  const clean: AccountsStoreData = { adminPasscodeHash: undefined, accounts: {} };
  if (!raw || typeof raw !== 'object') return clean;
  const obj = raw as Record<string, any>;
  if (typeof obj.adminPasscodeHash === 'string' && obj.adminPasscodeHash.includes(':')) {
    clean.adminPasscodeHash = obj.adminPasscodeHash;
  }
  if (obj.accounts && typeof obj.accounts === 'object') {
    Object.entries(obj.accounts).forEach(([k, v]: [string, any]) => {
      const cleanSlug = sanitizeSlug(k);
      if (cleanSlug && v && typeof v === 'object' && typeof v.passcodeHash === 'string') {
        clean.accounts[cleanSlug] = {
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
  return clean;
}

export async function loadAccountsStore(): Promise<AccountsStoreData> {
  const fromKv = await kvGetJson<AccountsStoreData>(KV_ACCOUNTS_KEY);
  if (fromKv) {
    const hydrated = hydrateAccountsStore(fromKv);
    memoryAccountsCache.adminPasscodeHash = hydrated.adminPasscodeHash;
    memoryAccountsCache.accounts = hydrated.accounts;
    return hydrated;
  }

  try {
    const raw = await fs.readFile(TMP_ACCOUNTS_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    const hydrated = hydrateAccountsStore(parsed);
    memoryAccountsCache.adminPasscodeHash = hydrated.adminPasscodeHash;
    memoryAccountsCache.accounts = hydrated.accounts;
    return hydrated;
  } catch {
    return memoryAccountsCache;
  }
}

export async function saveAccountsStore(store: AccountsStoreData): Promise<void> {
  memoryAccountsCache.adminPasscodeHash = store.adminPasscodeHash;
  memoryAccountsCache.accounts = store.accounts;
  await kvSetJson(KV_ACCOUNTS_KEY, store);
  try {
    await fs.writeFile(TMP_ACCOUNTS_FILE, JSON.stringify(store, null, 2), { encoding: 'utf-8', mode: 0o600 });
  } catch {
    // Ignore /tmp write issues in restricted runtimes
  }
}

export function verifyAdminPasscode(candidate: string, store: AccountsStoreData): boolean {
  const envPass = getEnvAdminPasscode();
  if (envPass) {
    return timingSafeCompareStrings(candidate, envPass);
  }
  if (store.adminPasscodeHash) {
    return verifyPasscodeHash(candidate, store.adminPasscodeHash);
  }
  return false;
}

export function checkRateLimit(key: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const rec = failedAttempts.get(key);
  if (!rec || now > rec.resetAt) return { allowed: true };
  if (rec.count >= 10) {
    return { allowed: false, retryAfterSec: Math.ceil((rec.resetAt - now) / 1000) };
  }
  return { allowed: true };
}

export function recordFailedAttempt(key: string): void {
  const now = Date.now();
  const rec = failedAttempts.get(key);
  if (!rec || now > rec.resetAt) {
    failedAttempts.set(key, { count: 1, resetAt: now + 5 * 60 * 1000 });
  } else {
    rec.count += 1;
  }
}

export function clearFailedAttempts(key: string): void {
  failedAttempts.delete(key);
}

export function buildDefaultRoomState(room: string, overrides?: Partial<{ brand: string; venue: string; overlayTheme: OverlayThemePreset }>) {
  return {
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
    venue: overrides?.venue || 'HARARE, ZIMBABWE',
    pot: '$500',
    showPot: true,
    brand: overrides?.brand || 'KRAVO PLATNUMZ OFFICIAL',
    room,
    overlayPosition: 'bottom',
    overlayTheme: overrides?.overlayTheme || 'royal',
    winnerBannerStyle: 'popup',
    activeShooter: 0,
    timeoutPlayer: 0,
    timeoutStartedAt: 0,
    timeoutDurationSec: 300,
    updatedAt: 1
  };
}

export async function canWriteRoom(
  roomSlug: string,
  bearerToken: string | null
): Promise<{ ok: boolean; status?: number; error?: string }> {
  const cleanSlug = sanitizeSlug(roomSlug);
  const store = await loadAccountsStore();
  const managed = store.accounts[cleanSlug];
  if (!managed) return { ok: true };
  if (managed.status === 'revoked') {
    return { ok: false, status: 403, error: 'Account access has been revoked by administrator.' };
  }
  const verified = verifyAuthToken(bearerToken);
  if (verified && (verified.role === 'admin' || (verified.role === 'account' && verified.slug === cleanSlug))) {
    return { ok: true };
  }
  return { ok: false, status: 401, error: 'Passcode unlock required to update this account scoreboard.' };
}

export async function getRoomState(rawRoom: string) {
  const room = (rawRoom || 'platnumz-live-match').trim().slice(0, 80) || 'platnumz-live-match';
  const fromKv = await kvGetJson<any>(`${KV_ROOM_PREFIX}${room}`);
  if (fromKv && typeof fromKv === 'object') {
    memoryRoomStates.set(room, fromKv);
    return fromKv;
  }

  try {
    const raw = await fs.readFile(TMP_ROOMS_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      Object.entries(parsed).forEach(([k, v]) => {
        if (!memoryRoomStates.has(k)) memoryRoomStates.set(k, v);
      });
    }
  } catch {
    // Ignore missing /tmp rooms file
  }

  return memoryRoomStates.get(room) || buildDefaultRoomState(room);
}

export async function applyRoomUpdate(rawRoom: string, incoming: any) {
  const room = (rawRoom || 'platnumz-live-match').trim().slice(0, 80) || 'platnumz-live-match';
  const existing = await getRoomState(room);
  if (!incoming || typeof incoming !== 'object') {
    return { updated: false, state: existing };
  }

  const incomingTime = Number(incoming.updatedAt) || 0;
  const existingTime = Number(existing?.updatedAt) || 0;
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

    memoryRoomStates.set(room, merged);
    await kvSetJson(`${KV_ROOM_PREFIX}${room}`, merged);
    try {
      const obj: Record<string, any> = {};
      memoryRoomStates.forEach((v, k) => {
        obj[k] = v;
      });
      await fs.writeFile(TMP_ROOMS_FILE, JSON.stringify(obj), 'utf-8');
    } catch {
      // Ignore /tmp write issues
    }

    return { updated: true, state: merged };
  }

  return { updated: false, state: existing };
}
