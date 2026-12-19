/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Trophy,
  Plus,
  Minus,
  RefreshCw,
  Copy,
  ExternalLink,
  Volume2,
  VolumeX,
  Check,
  Github,
  Tv,
  Gamepad2,
  Globe,
  Download,
  Flame,
  ArrowLeftRight,
  Smartphone,
  X,
  Share2,
  Search,
  Sparkles,
  Terminal,
  Monitor,
  FolderDown,
  BarChart2,
  Award,
  FileText,
  Percent,
  User,
  Users,
  Settings,
  Lock,
  Unlock,
  Eye,
  EyeOff,
  UserPlus,
  Trash2,
  Link2,
  Sliders,
  History,
  Key,
  Shield,
  ShieldAlert,
  ShieldCheck,
  UserX,
  UserCheck,
  AlertTriangle,
  Zap,
  Clock,
  Play
} from 'lucide-react';
import { usePWAInstall } from './usePWAInstall';
import { WORLD_COUNTRIES, Country, getCountryCode, getFlagEmoji } from './countries';
import { FlagBadge } from './FlagBadge';
import { RealtimeSyncEngine, SyncMode } from './realtimeSync';
import {
  useAuth,
  ManagedAccount,
  OverlayThemePreset,
  parseAccountSlugFromLocation
} from './AuthContext';

export interface ScoreState {
  name1: string;
  name2: string;
  nameBold1?: boolean;
  nameBold2?: boolean;
  flag1: string;
  flag2: string;
  avatar1?: string;
  avatar2?: string;
  score1: number;
  score2: number;
  br1: number;
  br2: number;
  appleRed1?: number;
  appleGreen1?: number;
  appleRed2?: number;
  appleGreen2?: number;
  raceTo: number;
  matchFormat?: 'race' | 'bestOf' | 'frames';
  matchType?: string;
  tournament: string;
  stage?: string;
  showStage?: boolean;
  venue: string;
  pot: string;
  showPot?: boolean;
  brand: string;
  room: string;
  overlayPosition?: 'bottom' | 'top';
  overlayTheme?: 'royal' | 'carbon' | 'emerald' | 'crimson';
  winnerBannerStyle?: 'popup' | 'compact' | 'off';
  activeShooter?: 0 | 1 | 2;
  timeoutPlayer?: 0 | 1 | 2 | 3;
  timeoutStartedAt?: number;
  timeoutDurationSec?: number;
  updatedAt: number;
  forceReset?: boolean;
}

function createBaselineState(
  roomName: string = 'platnumz-live-match',
  brandName: string = 'KRAVO PLATNUMZ OFFICIAL',
  venueName: string = 'HARARE, ZIMBABWE',
  overlayTheme: OverlayThemePreset = 'royal'
): ScoreState {
  return {
    name1: 'PLAYER 1',
    name2: 'PLAYER 2',
    nameBold1: true,
    nameBold2: true,
    flag1: '🇿🇼',
    flag2: '🇿🇼',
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
    matchType: 'CHALLENGE MATCH',
    tournament: 'CHALLENGE MATCH',
    stage: '',
    showStage: false,
    venue: venueName,
    pot: '$500',
    showPot: true,
    brand: brandName,
    room: roomName,
    overlayPosition: 'bottom',
    overlayTheme,
    winnerBannerStyle: 'popup',
    activeShooter: 0,
    timeoutPlayer: 0,
    timeoutStartedAt: 0,
    timeoutDurationSec: 300,
    updatedAt: 1
  };
}

function loadInitialStateForSlug(slug: string | null): ScoreState {
  const targetRoom = slug || 'platnumz-live-match';
  const baseline = createBaselineState(targetRoom);
  try {
    const key = slug ? `platnumz_state_${slug}` : 'platnumz-scoreboard-state';
    const saved = localStorage.getItem(key);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && typeof parsed === 'object') {
        const parsedTime = Number(parsed.updatedAt) || 0;
        return {
          ...baseline,
          matchType: parsed.matchType || parsed.tournament || 'CHALLENGE MATCH',
          tournament: parsed.tournament || parsed.matchType || 'CHALLENGE MATCH',
          ...parsed,
          room: slug || parsed.room || 'platnumz-live-match',
          updatedAt: parsedTime > 1 ? parsedTime : (parsed.name1 && parsed.name1 !== 'PLAYER 1' ? Date.now() : 1)
        };
      }
    }
  } catch (e) {}
  return baseline;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<'controller' | 'preview' | 'account' | 'admin' | 'flags' | 'install' | 'github'>('controller');
  const {
    accountSlug,
    accountInfo,
    accountLoading,
    accountNotFound,
    accountToken,
    accountUnlocked,
    isAccountRevoked,
    unlockAccount,
    lockAccount,
    updateAccountBranding,
    navigateToAccount,
    navigateToHome,

    adminStatus,
    adminToken,
    adminUnlocked,
    refreshAdminStatus,
    claimAdminHub,
    unlockAdminHub,
    lockAdminHub,
    changeAdminPasscode,
    fetchAllAccounts,
    createManagedAccount,
    resetAccountPasscode,
    setAccountStatus,
    deleteManagedAccount
  } = useAuth();

  // Admin Hub State (Passcode-Protected Multi-Account Manager)
  const [adminAccounts, setAdminAccounts] = useState<ManagedAccount[]>([]);
  const [loadingAdminAccounts, setLoadingAdminAccounts] = useState(false);
  const [adminSearchQuery, setAdminSearchQuery] = useState('');
  const [revokingAccount, setRevokingAccount] = useState<ManagedAccount | null>(null);
  const [revocationReason, setRevocationReason] = useState('');
  const [actionProcessingSlug, setActionProcessingSlug] = useState<string | null>(null);
  const [resettingAccount, setResettingAccount] = useState<ManagedAccount | null>(null);
  const [resetPasscodeInput, setResetPasscodeInput] = useState('');
  const [showResetPass, setShowResetPass] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState<ManagedAccount | null>(null);

  // Admin Passcode Gate & Setup States
  const [adminPassInput, setAdminPassInput] = useState('');
  const [showAdminPass, setShowAdminPass] = useState(false);
  const [adminClaimInput, setAdminClaimInput] = useState('');
  const [adminClaimConfirm, setAdminClaimConfirm] = useState('');
  const [adminAuthError, setAdminAuthError] = useState<string | null>(null);
  const [adminAuthBusy, setAdminAuthBusy] = useState(false);

  // Change Admin Passcode Modal States
  const [showChangeAdminModal, setShowChangeAdminModal] = useState(false);
  const [currentAdminPassInput, setCurrentAdminPassInput] = useState('');
  const [newAdminPassInput, setNewAdminPassInput] = useState('');
  const [changeAdminBusy, setChangeAdminBusy] = useState(false);
  const [changeAdminError, setChangeAdminError] = useState<string | null>(null);

  // Create Account Form States
  const [newAccName, setNewAccName] = useState('');
  const [newAccSlug, setNewAccSlug] = useState('');
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(false);
  const [newAccPasscode, setNewAccPasscode] = useState('');
  const [showNewAccPass, setShowNewAccPass] = useState(false);
  const [newAccBrand, setNewAccBrand] = useState('');
  const [newAccVenue, setNewAccVenue] = useState('');
  const [newAccTheme, setNewAccTheme] = useState<OverlayThemePreset>('royal');
  const [creatingAccount, setCreatingAccount] = useState(false);
  const [createAccError, setCreateAccError] = useState<string | null>(null);
  const [createdCreds, setCreatedCreds] = useState<{
    displayName: string;
    slug: string;
    passcode: string;
    brandName: string;
    actionLabel: string;
  } | null>(null);

  // /u/<slug> Account Portal Passcode Gate States
  const [portalPassInput, setPortalPassInput] = useState('');
  const [showPortalPass, setShowPortalPass] = useState(false);
  const [portalAuthError, setPortalAuthError] = useState<string | null>(null);
  const [portalUnlocking, setPortalUnlocking] = useState(false);

  // Branding save busy state (for /u/<slug> channel branding persistence)
  const [savingBranding, setSavingBranding] = useState(false);

  // PWA Install Hook
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);

  // Core state initialized from localStorage (isolated per /u/<slug> when on an account URL)
  const [state, setState] = useState<ScoreState>(() => loadInitialStateForSlug(parseAccountSlugFromLocation()));

  const [timeoutNowMs, setTimeoutNowMs] = useState<number>(() => Date.now());
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [flagSearch, setFlagSearch] = useState('');
  const [selectedRegion, setSelectedRegion] = useState<string>('All');
  const [syncStatus, setSyncStatus] = useState<'connected' | 'syncing' | 'offline'>('connected');
  const [syncMode, setSyncMode] = useState<SyncMode>(() => {
    try {
      const saved = localStorage.getItem('platnumz-sync-mode');
      if (saved === 'auto' || saved === 'local' || saved === 'cloud') return saved;
    } catch (e) {}
    return 'auto';
  });

  // Quick flag picker modal for cards
  const [targetPlayerForFlag, setTargetPlayerForFlag] = useState<1 | 2 | null>(null);

  // In-app confirmation modal (works reliably inside iframes and standalone PWAs)
  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean;
    title: string;
    description: string;
    confirmText?: string;
    cancelText?: string;
    isDestructive?: boolean;
    onConfirm: () => void;
  } | null>(null);

  // Post-match summary report modal state
  const [showMatchReportModal, setShowMatchReportModal] = useState(false);
  const hasAutoOpenedReportRef = useRef(false);

  // Live OBS Preview simulator refresh & loading state
  const [previewReloadKey, setPreviewReloadKey] = useState(0);
  const [previewLoaded, setPreviewLoaded] = useState(false);

  // Git state
  const [githubToken, setGithubToken] = useState('');
  const [gitStatusData, setGitStatusData] = useState<{ branch: string; log: string; status: string } | null>(null);
  const [gitLoading, setGitLoading] = useState(false);
  const [gitOutput, setGitOutput] = useState<{ success: boolean; message: string } | null>(null);

  const channelRef = useRef<BroadcastChannel | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const name1InputRef = useRef<HTMLInputElement | null>(null);
  const name2InputRef = useRef<HTMLInputElement | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const stripNameBoldMarkers = (val: string) => (val || '').replace(/\*\*/g, '');

  const renderFormattedNameJSX = (raw: string, isAllBold: boolean = true) => {
    const str = raw || '';
    const hasMarkers = /\*\*[^*]+\*\*/.test(str);
    if (hasMarkers) {
      const parts = str.split(/(\*\*[^*]+\*\*)/g);
      return parts.map((part, i) => {
        if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
          return (
            <strong key={i} className="font-black text-white">
              {part.slice(2, -2)}
            </strong>
          );
        }
        return (
          <span key={i} className="font-normal text-slate-300">
            {part}
          </span>
        );
      });
    }
    return (
      <span className={isAllBold === false ? 'font-normal text-slate-200' : 'font-black text-white'}>
        {stripNameBoldMarkers(str)}
      </span>
    );
  };

  const slugifyAccountName = (val: string) => {
    return val
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 36);
  };

  const generateRandomPasscode = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const bytes = new Uint8Array(8);
    if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
      window.crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    let out = '';
    for (let i = 0; i < 8; i++) {
      out += chars[bytes[i] % chars.length];
    }
    return `${out.slice(0, 4)}-${out.slice(4)}`;
  };

  // Ensure restricted tabs aren't active inside isolated /u/<slug> portals
  useEffect(() => {
    if (accountSlug && (activeTab === 'admin' || activeTab === 'github')) {
      setActiveTab('controller');
    }
  }, [accountSlug, activeTab]);

  // Admin Hub Functions
  const loadAccountsForAdmin = useCallback(async () => {
    if (!adminUnlocked) return;
    setLoadingAdminAccounts(true);
    try {
      const accounts = await fetchAllAccounts();
      setAdminAccounts(accounts);
    } catch (err: any) {
      showToast('Error loading accounts: ' + (err.message || 'Unauthorized'));
    } finally {
      setLoadingAdminAccounts(false);
    }
  }, [adminUnlocked, fetchAllAccounts]);

  useEffect(() => {
    if (activeTab === 'admin' && adminUnlocked && !accountSlug) {
      loadAccountsForAdmin();
    }
  }, [activeTab, adminUnlocked, accountSlug, loadAccountsForAdmin]);

  const handleClaimAdminHub = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminAuthError(null);
    const trimmed = adminClaimInput.trim();
    const confirmTrimmed = adminClaimConfirm.trim();
    if (trimmed.length < 6) {
      setAdminAuthError('Admin passcode must be at least 6 characters.');
      return;
    }
    if (trimmed !== confirmTrimmed) {
      setAdminAuthError('Passcodes do not match.');
      return;
    }
    setAdminAuthBusy(true);
    try {
      await claimAdminHub(trimmed);
      setAdminClaimInput('');
      setAdminClaimConfirm('');
      showToast('Admin Hub claimed & unlocked!');
    } catch (err: any) {
      setAdminAuthError(err.message || 'Failed to claim Admin Hub.');
    } finally {
      setAdminAuthBusy(false);
    }
  };

  const handleUnlockAdminHub = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminAuthError(null);
    if (!adminPassInput.trim()) {
      setAdminAuthError('Please enter your admin passcode.');
      return;
    }
    setAdminAuthBusy(true);
    try {
      await unlockAdminHub(adminPassInput);
      setAdminPassInput('');
      showToast('Admin Hub unlocked');
    } catch (err: any) {
      setAdminAuthError(err.message || 'Incorrect passcode.');
    } finally {
      setAdminAuthBusy(false);
    }
  };

  const handleChangeAdminPasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    setChangeAdminError(null);
    if (newAdminPassInput.trim().length < 6) {
      setChangeAdminError('New admin passcode must be at least 6 characters.');
      return;
    }
    setChangeAdminBusy(true);
    try {
      await changeAdminPasscode(currentAdminPassInput, newAdminPassInput);
      setCurrentAdminPassInput('');
      setNewAdminPassInput('');
      setShowChangeAdminModal(false);
      showToast('Admin Hub passcode updated!');
    } catch (err: any) {
      setChangeAdminError(err.message || 'Failed to update admin passcode.');
    } finally {
      setChangeAdminBusy(false);
    }
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateAccError(null);
    const cleanName = newAccName.trim();
    const cleanSlug = (newAccSlug || slugifyAccountName(cleanName)).trim().toLowerCase();
    const cleanPass = newAccPasscode.trim();
    if (!cleanName) {
      setCreateAccError('Please enter the operator / club name.');
      return;
    }
    if (!/^[a-z0-9][a-z0-9_-]{1,47}$/.test(cleanSlug)) {
      setCreateAccError('URL slug must be 2–48 chars (lowercase letters, numbers, hyphens, underscores).');
      return;
    }
    if (cleanPass.length < 4) {
      setCreateAccError('Account passcode must be at least 4 characters.');
      return;
    }

    setCreatingAccount(true);
    try {
      const created = await createManagedAccount({
        displayName: cleanName,
        slug: cleanSlug,
        passcode: cleanPass,
        brandName: newAccBrand.trim() || cleanName.toUpperCase(),
        defaultVenue: newAccVenue.trim() || 'HARARE, ZIMBABWE',
        overlayTheme: newAccTheme
      });
      setCreatedCreds({
        displayName: created.displayName,
        slug: created.slug,
        passcode: cleanPass,
        brandName: created.brandName,
        actionLabel: 'Account Created'
      });
      setNewAccName('');
      setNewAccSlug('');
      setSlugManuallyEdited(false);
      setNewAccPasscode('');
      setNewAccBrand('');
      setNewAccVenue('');
      showToast(`Created /u/${created.slug}`);
      await loadAccountsForAdmin();
    } catch (err: any) {
      setCreateAccError(err.message || 'Failed to create account.');
    } finally {
      setCreatingAccount(false);
    }
  };

  const handleConfirmResetPasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resettingAccount) return;
    if (resetPasscodeInput.trim().length < 4) {
      showToast('Passcode must be at least 4 characters');
      return;
    }
    setActionProcessingSlug(resettingAccount.slug);
    try {
      const updated = await resetAccountPasscode(resettingAccount.slug, resetPasscodeInput.trim());
      setCreatedCreds({
        displayName: updated.displayName,
        slug: updated.slug,
        passcode: resetPasscodeInput.trim(),
        brandName: updated.brandName,
        actionLabel: 'Passcode Updated'
      });
      showToast(`Updated passcode for /u/${updated.slug}`);
      setResettingAccount(null);
      setResetPasscodeInput('');
      await loadAccountsForAdmin();
    } catch (err: any) {
      showToast('Failed to reset passcode: ' + (err.message || 'Error'));
    } finally {
      setActionProcessingSlug(null);
    }
  };

  const handleConfirmRevoke = async () => {
    if (!revokingAccount) return;
    setActionProcessingSlug(revokingAccount.slug);
    try {
      await setAccountStatus(
        revokingAccount.slug,
        'revoked',
        revocationReason.trim() || 'Access revoked by administrator'
      );
      showToast(`Access revoked for /u/${revokingAccount.slug}`);
      setRevokingAccount(null);
      setRevocationReason('');
      await loadAccountsForAdmin();
    } catch (err: any) {
      showToast('Failed to revoke access: ' + (err.message || 'Error'));
    } finally {
      setActionProcessingSlug(null);
    }
  };

  const handleRestoreAccess = async (targetAcc: ManagedAccount) => {
    setActionProcessingSlug(targetAcc.slug);
    try {
      await setAccountStatus(targetAcc.slug, 'active');
      showToast(`Access restored for /u/${targetAcc.slug}`);
      await loadAccountsForAdmin();
    } catch (err: any) {
      showToast('Failed to restore access: ' + (err.message || 'Error'));
    } finally {
      setActionProcessingSlug(null);
    }
  };

  const handleConfirmDeleteAccount = async () => {
    if (!deletingAccount) return;
    setActionProcessingSlug(deletingAccount.slug);
    try {
      await deleteManagedAccount(deletingAccount.slug);
      showToast(`Deleted account /u/${deletingAccount.slug}`);
      if (createdCreds?.slug === deletingAccount.slug) setCreatedCreds(null);
      setDeletingAccount(null);
      await loadAccountsForAdmin();
    } catch (err: any) {
      showToast('Failed to delete account: ' + (err.message || 'Error'));
    } finally {
      setActionProcessingSlug(null);
    }
  };

  const handleUnlockPortal = async (e: React.FormEvent) => {
    e.preventDefault();
    setPortalAuthError(null);
    if (!portalPassInput.trim()) {
      setPortalAuthError('Please enter your assigned passcode.');
      return;
    }
    setPortalUnlocking(true);
    try {
      await unlockAccount(portalPassInput.trim());
      setPortalPassInput('');
      showToast('Scoreboard unlocked!');
    } catch (err: any) {
      setPortalAuthError(err.message || 'Incorrect passcode.');
    } finally {
      setPortalUnlocking(false);
    }
  };

  // Online status tracker
  useEffect(() => {
    const handleOnline = () => { setIsOnline(true); showToast('Online mode restored'); };
    const handleOffline = () => { setIsOnline(false); showToast('Offline mode — Local cache active'); };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Local 1-second tick while a timeout is active (zero network writes needed)
  useEffect(() => {
    if (!(state.timeoutPlayer && state.timeoutPlayer > 0)) return;
    setTimeoutNowMs(Date.now());
    const id = setInterval(() => {
      setTimeoutNowMs(Date.now());
    }, 1000);
    return () => clearInterval(id);
  }, [state.timeoutPlayer, state.timeoutStartedAt]);

  // Web Audio Synthesizer
  const getAudioContext = useCallback(() => {
    if (!audioCtxRef.current) {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) audioCtxRef.current = new AudioCtx();
    }
    if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume();
    }
    return audioCtxRef.current;
  }, []);

  const playScoreChime = useCallback(() => {
    if (!soundEnabled) return;
    try {
      const ctx = getAudioContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      [523.25, 659.25, 783.99].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now + idx * 0.08);
        gain.gain.setValueAtTime(0.18, now + idx * 0.08);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.08 + 0.22);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.08);
        osc.stop(now + idx * 0.08 + 0.25);
      });
    } catch (e) {}
  }, [soundEnabled, getAudioContext]);

  const playBreakAndRunChime = useCallback(() => {
    if (!soundEnabled) return;
    try {
      const ctx = getAudioContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      [440, 554.37, 659.25, 880].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.06);
        gain.gain.setValueAtTime(0.2, now + idx * 0.06);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.06 + 0.2);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.06);
        osc.stop(now + idx * 0.06 + 0.22);
      });
    } catch (e) {}
  }, [soundEnabled, getAudioContext]);

  const syncEngineRef = useRef<RealtimeSyncEngine | null>(null);
  const prevAccountSlugRef = useRef<string | null>(accountSlug);

  // Initialize / re-scope Real-Time Sync Engine whenever navigating between / and /u/<slug>
  useEffect(() => {
    let targetRoom = latestStateRef.current.room || 'platnumz-live-match';
    if (prevAccountSlugRef.current !== accountSlug) {
      prevAccountSlugRef.current = accountSlug;
      const nextInitial = loadInitialStateForSlug(accountSlug);
      latestStateRef.current = nextInitial;
      setState(nextInitial);
      targetRoom = nextInitial.room;
    } else if (accountSlug) {
      targetRoom = accountSlug;
    }

    const activeToken = accountSlug ? accountToken : adminToken;
    const engine = new RealtimeSyncEngine({
      onStateReceived: (remoteState) => {
        const remoteTime = Number(remoteState.updatedAt) || 0;
        const isForceReset = remoteState.forceReset === true;
        setState((prev) => {
          const localTime = Number(prev.updatedAt) || 0;
          if (!isForceReset) {
            if (localTime > 1 && remoteTime <= 1) {
              queueMicrotask(() => engine.reconcileStaleRemote(prev));
              return prev;
            }
            if (localTime > remoteTime && localTime > 1) {
              queueMicrotask(() => engine.reconcileStaleRemote(prev));
              return prev;
            }
          }
          const cleanRemote = { ...remoteState };
          delete cleanRemote.forceReset;
          const nextTime = isForceReset
            ? Math.max(remoteTime || Date.now(), localTime + 1, Date.now())
            : remoteTime > 0
              ? remoteTime
              : localTime;
          engine.notifyRemoteTime(nextTime);
          const merged = {
            ...prev,
            ...cleanRemote,
            room: accountSlug || cleanRemote.room || prev.room,
            updatedAt: nextTime
          };
          try {
            const serialized = JSON.stringify(merged);
            if (!accountSlug) {
              localStorage.setItem('platnumz-scoreboard-state', serialized);
              sessionStorage.setItem('platnumz-scoreboard-state', serialized);
            }
            if (merged.room) {
              localStorage.setItem(`platnumz_state_${merged.room}`, serialized);
              sessionStorage.setItem(`platnumz_state_${merged.room}`, serialized);
            }
          } catch (e) {}
          return merged;
        });
      },
      onStatusChange: (status) => {
        setSyncStatus(status);
      },
      onSyncError: (msg) => {
        showToast(msg);
      },
      initialSyncMode: syncMode,
      authToken: activeToken,
      isolatedRoom: accountSlug
    });

    syncEngineRef.current = engine;
    engine.setRoom(targetRoom);

    return () => {
      engine.destroy();
      if (syncEngineRef.current === engine) {
        syncEngineRef.current = null;
      }
    };
  }, [accountSlug]);

  // Keep Bearer token synced cleanly in memory on the active SyncEngine
  useEffect(() => {
    const activeToken = accountSlug ? accountToken : adminToken;
    syncEngineRef.current?.setAuthToken(activeToken);
  }, [accountSlug, accountToken, adminToken]);

  // Update room in sync engine when changed
  useEffect(() => {
    if (syncEngineRef.current && state.room) {
      syncEngineRef.current.setRoom(state.room);
    }
  }, [state.room]);

  const syncDebounceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const pendingSyncStateRef = useRef<ScoreState | null>(null);
  const latestStateRef = useRef<ScoreState>(state);
  latestStateRef.current = state;

  const getNextTs = useCallback((prevTs?: number) => {
    const base = prevTs ?? latestStateRef.current.updatedAt ?? 0;
    if (syncEngineRef.current) {
      return syncEngineRef.current.getNextTimestamp(base);
    }
    return Math.max(Date.now(), (Number(base) || 0) + 1);
  }, []);

  // REAL-TIME MULTI-CHANNEL SYNC (Immediate localStorage + Immediate for score buttons, debounced network for typing)
  const syncState = useCallback((newState: ScoreState, immediate: boolean = true) => {
    const cleanTarget: ScoreState = { ...newState };
    const isForceReset = cleanTarget.forceReset === true;
    delete cleanTarget.forceReset;

    // Force room isolation when operating an /u/<slug> account URL
    if (accountSlug) {
      cleanTarget.room = accountSlug;
    }

    const minBase = Math.max(Number(cleanTarget.updatedAt) || 0, Number(latestStateRef.current.updatedAt) || 0);
    const nextTime = getNextTs(minBase);

    const localSnapshot: ScoreState = { ...cleanTarget, updatedAt: nextTime };
    const wirePayload: ScoreState = isForceReset
      ? { ...localSnapshot, forceReset: true }
      : localSnapshot;

    latestStateRef.current = localSnapshot;
    setState(localSnapshot);
    pendingSyncStateRef.current = wirePayload;

    try {
      const serialized = JSON.stringify(localSnapshot);
      if (!accountSlug) {
        localStorage.setItem('platnumz-scoreboard-state', serialized);
        sessionStorage.setItem('platnumz-scoreboard-state', serialized);
      }
      if (localSnapshot.room) {
        localStorage.setItem(`platnumz_state_${localSnapshot.room}`, serialized);
        sessionStorage.setItem(`platnumz_state_${localSnapshot.room}`, serialized);
      }
    } catch (e) {}

    const executeSync = (targetState: ScoreState, isImmediate: boolean) => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setSyncStatus('offline');
      }

      if (syncEngineRef.current) {
        syncEngineRef.current.publish(targetState, isImmediate);
      }
    };

    const debounceMs = syncMode === 'cloud' ? 0 : 180;
    if (immediate || debounceMs === 0) {
      if (syncDebounceTimerRef.current) {
        clearTimeout(syncDebounceTimerRef.current);
        syncDebounceTimerRef.current = null;
      }
      executeSync(wirePayload, true);
    } else {
      if (syncDebounceTimerRef.current) {
        clearTimeout(syncDebounceTimerRef.current);
      }
      syncDebounceTimerRef.current = setTimeout(() => {
        syncDebounceTimerRef.current = null;
        if (pendingSyncStateRef.current) {
          executeSync(pendingSyncStateRef.current, true);
        }
      }, debounceMs);
    }
  }, [getNextTs, syncMode, accountSlug]);

  // Apply managed account defaults (/u/<slug>) without clobbering an active match
  useEffect(() => {
    if (!accountInfo) return;
    const prev = latestStateRef.current;
    const targetRoom = accountInfo.slug;
    if (Number(prev.updatedAt) <= 1) {
      let cachedForRoom: Partial<ScoreState> | null = null;
      try {
        const raw = localStorage.getItem(`platnumz_state_${targetRoom}`);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object' && Number(parsed.updatedAt) > 1) {
            cachedForRoom = parsed;
          }
        }
      } catch (e) {}

      const nextLocal: ScoreState = cachedForRoom
        ? {
            ...prev,
            ...cachedForRoom,
            room: targetRoom
          }
        : {
            ...prev,
            room: targetRoom,
            brand: accountInfo.brandName || prev.brand,
            venue: accountInfo.defaultVenue || prev.venue,
            overlayTheme: accountInfo.overlayTheme || prev.overlayTheme || 'royal',
            updatedAt: 1
          };
      latestStateRef.current = nextLocal;
      setState(nextLocal);
      try {
        localStorage.setItem(`platnumz_state_${targetRoom}`, JSON.stringify(nextLocal));
      } catch (e) {}
    } else if (prev.room !== targetRoom) {
      const nextLocal: ScoreState = { ...prev, room: targetRoom };
      latestStateRef.current = nextLocal;
      setState(nextLocal);
    }
  }, [accountInfo]);

  const flushSync = useCallback((useBeacon: boolean = false) => {
    if (syncDebounceTimerRef.current) {
      clearTimeout(syncDebounceTimerRef.current);
      syncDebounceTimerRef.current = null;
    }
    if (pendingSyncStateRef.current) {
      const target = pendingSyncStateRef.current;
      const persisted = { ...target };
      delete persisted.forceReset;
      try {
        const serialized = JSON.stringify(persisted);
        if (!accountSlug) {
          localStorage.setItem('platnumz-scoreboard-state', serialized);
        }
        if (persisted.room) {
          localStorage.setItem(`platnumz_state_${persisted.room}`, serialized);
        }
      } catch (e) {}
      if (syncEngineRef.current) {
        syncEngineRef.current.publish(target, true);
        if (useBeacon) {
          syncEngineRef.current.flushPending(true);
        }
      }
    } else if (useBeacon && syncEngineRef.current) {
      syncEngineRef.current.flushPending(true);
    }
  }, [accountSlug]);

  // Flush any pending edits synchronously before page refresh / close / backgrounding
  useEffect(() => {
    const handleBeforeUnload = () => flushSync(true);
    const handleVisibilityHide = () => {
      if (document.visibilityState === 'hidden') {
        flushSync(true);
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handleBeforeUnload);
    document.addEventListener('visibilitychange', handleVisibilityHide);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handleBeforeUnload);
      document.removeEventListener('visibilitychange', handleVisibilityHide);
    };
  }, [flushSync]);

  // Listen to incoming real-time updates from Server SSE & API with resilient auto-reconnect
  useEffect(() => {
    const currentRoom = accountSlug || state.room || 'platnumz-live-match';
    let disposed = false;
    let sse: EventSource | null = null;
    let sseReconnectTimer: NodeJS.Timeout | null = null;
    let sseRetryCount = 0;

    const applyIncomingFromServer = (remoteState: ScoreState) => {
      const serverTime = Number(remoteState.updatedAt) || 0;
      const isForceReset = remoteState.forceReset === true;
      setState((prev) => {
        const localTime = Number(prev.updatedAt) || 0;
        if (!isForceReset) {
          if (localTime > 1 && serverTime <= 1) {
            queueMicrotask(() => syncEngineRef.current?.reconcileStaleRemote(prev));
            return prev;
          }
          if (localTime > serverTime && localTime > 1) {
            queueMicrotask(() => syncEngineRef.current?.reconcileStaleRemote(prev));
            return prev;
          }
        }
        const cleanRemote = { ...remoteState };
        delete cleanRemote.forceReset;
        const nextTime = isForceReset
          ? Math.max(serverTime || Date.now(), localTime + 1, Date.now())
          : serverTime > 0
            ? serverTime
            : localTime;
        syncEngineRef.current?.notifyRemoteTime(nextTime);
        const merged = {
          ...prev,
          ...cleanRemote,
          room: accountSlug || cleanRemote.room || prev.room,
          updatedAt: nextTime
        };
        try {
          const serialized = JSON.stringify(merged);
          if (!accountSlug) {
            localStorage.setItem('platnumz-scoreboard-state', serialized);
          }
          if (merged.room) {
            localStorage.setItem(`platnumz_state_${merged.room}`, serialized);
          }
        } catch (e) {}
        return merged;
      });
    };

    const fetchServerState = () => {
      if (disposed) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      fetch(`/api/sync/${encodeURIComponent(currentRoom)}`, { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (!disposed && data && data.success && data.state) {
            applyIncomingFromServer(data.state);
          }
        })
        .catch(() => {});
    };

    const connectSse = () => {
      if (disposed) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      if (sse) {
        try { sse.close(); } catch (e) {}
        sse = null;
      }
      try {
        sse = new EventSource(`/api/sync/${encodeURIComponent(currentRoom)}/events`);
        sse.onopen = () => {
          if (disposed) return;
          sseRetryCount = 0;
          syncEngineRef.current?.setSseConnected(true);
        };
        sse.onmessage = (event) => {
          if (disposed || !event.data) return;
          try {
            const remoteState = JSON.parse(event.data);
            if (remoteState && typeof remoteState === 'object') {
              applyIncomingFromServer(remoteState);
              syncEngineRef.current?.setSseConnected(true);
            }
          } catch (e) {}
        };
        sse.onerror = () => {
          syncEngineRef.current?.setSseConnected(false);
          if (sse) {
            try { sse.close(); } catch (e) {}
            sse = null;
          }
          if (!disposed && !sseReconnectTimer && (typeof navigator === 'undefined' || navigator.onLine)) {
            const delays = [2000, 5000, 10000];
            const delay = delays[Math.min(sseRetryCount, delays.length - 1)];
            sseRetryCount++;
            sseReconnectTimer = setTimeout(() => {
              sseReconnectTimer = null;
              connectSse();
            }, delay);
          }
        };
      } catch (e) {}
    };

    fetchServerState();
    connectSse();

    const handleResume = () => {
      if (disposed) return;
      fetchServerState();
      if (!sse || sse.readyState === EventSource.CLOSED) {
        sseRetryCount = 0;
        connectSse();
      }
    };
    const handleVis = () => {
      if (document.visibilityState === 'visible') handleResume();
    };

    window.addEventListener('online', handleResume);
    window.addEventListener('focus', handleResume);
    document.addEventListener('visibilitychange', handleVis);

    return () => {
      disposed = true;
      syncEngineRef.current?.setSseConnected(false);
      if (sseReconnectTimer) clearTimeout(sseReconnectTimer);
      if (sse) {
        try { sse.close(); } catch (e) {}
      }
      window.removeEventListener('online', handleResume);
      window.removeEventListener('focus', handleResume);
      document.removeEventListener('visibilitychange', handleVis);
    };
  }, [state.room]);

  // Keyboard hotkeys
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (accountSlug && !accountUnlocked) return;
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName || '')) return;

      const k = e.key.toUpperCase();
      if (k === 'Q') {
        e.preventDefault();
        updateScore(1, 1);
      } else if (k === 'A') {
        e.preventDefault();
        updateScore(1, -1);
      } else if (k === 'P') {
        e.preventDefault();
        updateScore(2, 1);
      } else if (k === 'L') {
        e.preventDefault();
        updateScore(2, -1);
      } else if (k === 'S') {
        e.preventDefault();
        swapPlayers();
      } else if (k === 'R') {
        e.preventDefault();
        resetScores();
      } else if (k === '1') {
        e.preventDefault();
        setActiveShooter(1);
      } else if (k === '2') {
        e.preventDefault();
        setActiveShooter(2);
      } else if (k === '0') {
        e.preventDefault();
        setActiveShooter(0);
      } else if (k === 'T') {
        e.preventDefault();
        setTimeoutState((latestStateRef.current.timeoutPlayer || 0) > 0 ? 0 : 3);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  const updateScore = (player: 1 | 2, delta: number) => {
    const prev = latestStateRef.current;
    const key = player === 1 ? 'score1' : 'score2';
    const newScore = Math.max(0, Math.min(999, prev[key] + delta));
    if (delta > 0) playScoreChime();
    const updated: ScoreState = { ...prev, [key]: newScore, updatedAt: getNextTs(prev.updatedAt) };
    syncState(updated, true);
  };

  const updateBreakAndRun = (player: 1 | 2, delta: number) => {
    const prev = latestStateRef.current;
    const key = player === 1 ? 'br1' : 'br2';
    const current = prev[key] || 0;
    const nextVal = Math.max(0, Math.min(99, current + delta));
    if (delta > 0) playBreakAndRunChime();
    const updated: ScoreState = { ...prev, [key]: nextVal, updatedAt: getNextTs(prev.updatedAt) };
    syncState(updated, true);
    showToast(`P${player} Break & Run: ${nextVal}`);
  };

  const updateApple = (player: 1 | 2, color: 'red' | 'green', delta: number) => {
    const prev = latestStateRef.current;
    const key = (player === 1
      ? (color === 'red' ? 'appleRed1' : 'appleGreen1')
      : (color === 'red' ? 'appleRed2' : 'appleGreen2')) as 'appleRed1' | 'appleGreen1' | 'appleRed2' | 'appleGreen2';
    const current = prev[key] || 0;
    const nextVal = Math.max(0, Math.min(99, current + delta));
    if (delta > 0) playBreakAndRunChime();
    const updated: ScoreState = { ...prev, [key]: nextVal, updatedAt: getNextTs(prev.updatedAt) };
    syncState(updated, true);
    showToast(`P${player} ${color === 'red' ? '🍎 Red Apple (One Visit Clearance)' : '🍏 Green Apple (Break & Run)'}: ${nextVal}`);
  };

  const setActiveShooter = (target: 0 | 1 | 2) => {
    const prev = latestStateRef.current;
    const current = prev.activeShooter || 0;
    const nextShooter: 0 | 1 | 2 = target !== 0 && current === target ? 0 : target;
    const updated: ScoreState = { ...prev, activeShooter: nextShooter, updatedAt: getNextTs(prev.updatedAt) };
    syncState(updated, true);
    if (nextShooter === 0) {
      showToast('On Table indicator removed');
    } else {
      const rawName = nextShooter === 1 ? (prev.name1 || 'PLAYER 1') : (prev.name2 || 'PLAYER 2');
      showToast(`${stripNameBoldMarkers(rawName)} marked ON TABLE`);
    }
  };

  const setTimeoutState = (target: 0 | 1 | 2 | 3, durationOverride?: number) => {
    const prev = latestStateRef.current;
    const current = prev.timeoutPlayer || 0;
    const nextTimeout: 0 | 1 | 2 | 3 = target === 0 ? 0 : (current > 0 ? 0 : 3);
    const durationSec = durationOverride !== undefined
      ? durationOverride
      : (prev.timeoutDurationSec !== undefined ? prev.timeoutDurationSec : 300);
    const nowMs = Date.now();
    setTimeoutNowMs(nowMs);
    const updated: ScoreState = {
      ...prev,
      timeoutPlayer: nextTimeout,
      timeoutStartedAt: nextTimeout > 0 ? nowMs : 0,
      timeoutDurationSec: durationSec,
      updatedAt: getNextTs(prev.updatedAt)
    };
    syncState(updated, true);
    if (nextTimeout === 0) {
      showToast('Timeout ended — Match resumed');
    } else {
      showToast('Players are on a timeout');
    }
  };

  const updateTimeoutDuration = (seconds: number) => {
    const prev = latestStateRef.current;
    const nowMs = Date.now();
    setTimeoutNowMs(nowMs);
    const updated: ScoreState = {
      ...prev,
      timeoutDurationSec: seconds,
      timeoutStartedAt: (prev.timeoutPlayer || 0) > 0 ? nowMs : 0,
      updatedAt: getNextTs(prev.updatedAt)
    };
    syncState(updated, true);
    showToast(seconds === 0 ? 'Timeout mode: Untimed' : `Timeout timer set to ${Math.round(seconds / 60)} min`);
  };

  const formatTimeoutDisplay = () => {
    const started = Number(state.timeoutStartedAt) || 0;
    const duration = state.timeoutDurationSec !== undefined ? Number(state.timeoutDurationSec) : 300;
    if (!started) return duration > 0 ? `${String(Math.floor(duration / 60)).padStart(2, '0')}:00` : '00:00';
    const elapsedSec = Math.max(0, Math.floor((timeoutNowMs - started) / 1000));
    const displaySec = duration > 0 ? Math.max(0, duration - elapsedSec) : elapsedSec;
    const mins = Math.floor(displaySec / 60);
    const secs = displaySec % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const applyNameBoldMode = (player: 1 | 2, mode: 'all' | 'normal' | 'first' | 'last' | 'selection') => {
    const prev = latestStateRef.current;
    const nameKey = player === 1 ? 'name1' : 'name2';
    const boldKey = player === 1 ? 'nameBold1' : 'nameBold2';
    const inputEl = player === 1 ? name1InputRef.current : name2InputRef.current;

    if (mode === 'selection') {
      const currentRaw = prev[nameKey] || '';
      const start = inputEl?.selectionStart ?? 0;
      const end = inputEl?.selectionEnd ?? 0;

      if (!inputEl || end <= start) {
        showToast('Highlight part of the name in the box first, or use 1st / Last');
        return;
      }

      const selected = currentRaw.slice(start, end);
      let nextName = currentRaw;
      if (selected.startsWith('**') && selected.endsWith('**') && selected.length > 4) {
        nextName = currentRaw.slice(0, start) + selected.slice(2, -2) + currentRaw.slice(end);
      } else if (
        start >= 2 &&
        currentRaw.slice(start - 2, start) === '**' &&
        currentRaw.slice(end, end + 2) === '**'
      ) {
        nextName = currentRaw.slice(0, start - 2) + selected + currentRaw.slice(end + 2);
      } else {
        const cleanSelected = selected.replace(/\*\*/g, '');
        if (!cleanSelected.trim()) return;
        nextName = currentRaw.slice(0, start) + `**${cleanSelected}**` + currentRaw.slice(end);
      }

      const updated: ScoreState = {
        ...prev,
        [nameKey]: nextName,
        [boldKey]: false,
        updatedAt: getNextTs(prev.updatedAt)
      };
      syncState(updated, true);
      showToast(`P${player} partial bold updated`);
      return;
    }

    const clean = stripNameBoldMarkers(prev[nameKey] || '').trim();
    let nextName = prev[nameKey] || '';
    let nextAllBold = prev[boldKey] !== false;

    if (mode === 'all') {
      nextName = stripNameBoldMarkers(prev[nameKey] || '');
      nextAllBold = true;
      showToast(`P${player} full name set to Bold`);
    } else if (mode === 'normal') {
      nextName = stripNameBoldMarkers(prev[nameKey] || '');
      nextAllBold = false;
      showToast(`P${player} name set to Normal weight`);
    } else if (mode === 'first') {
      const words = clean.split(/\s+/).filter(Boolean);
      if (words.length > 0) {
        nextName = words.length === 1 ? `**${words[0]}**` : `**${words[0]}** ${words.slice(1).join(' ')}`;
      }
      nextAllBold = false;
      showToast(`P${player} first word set to Bold`);
    } else if (mode === 'last') {
      const words = clean.split(/\s+/).filter(Boolean);
      if (words.length > 0) {
        nextName =
          words.length === 1
            ? `**${words[0]}**`
            : `${words.slice(0, -1).join(' ')} **${words[words.length - 1]}**`;
      }
      nextAllBold = false;
      showToast(`P${player} last word set to Bold`);
    }

    const updated: ScoreState = {
      ...prev,
      [nameKey]: nextName,
      [boldKey]: nextAllBold,
      updatedAt: getNextTs(prev.updatedAt)
    };
    syncState(updated, true);
  };

  const swapPlayers = () => {
    const prev = latestStateRef.current;
    const nextShooter: 0 | 1 | 2 =
      prev.activeShooter === 1 ? 2 : prev.activeShooter === 2 ? 1 : 0;
    const nextTimeout: 0 | 1 | 2 | 3 =
      prev.timeoutPlayer === 1 ? 2 : prev.timeoutPlayer === 2 ? 1 : (prev.timeoutPlayer || 0);
    const updated: ScoreState = {
      ...prev,
      name1: prev.name2,
      name2: prev.name1,
      nameBold1: prev.nameBold2 ?? true,
      nameBold2: prev.nameBold1 ?? true,
      flag1: prev.flag2,
      flag2: prev.flag1,
      avatar1: prev.avatar2,
      avatar2: prev.avatar1,
      score1: prev.score2,
      score2: prev.score1,
      br1: prev.br2 || 0,
      br2: prev.br1 || 0,
      appleRed1: prev.appleRed2 || 0,
      appleRed2: prev.appleRed1 || 0,
      appleGreen1: prev.appleGreen2 || 0,
      appleGreen2: prev.appleGreen1 || 0,
      activeShooter: nextShooter,
      timeoutPlayer: nextTimeout,
      updatedAt: getNextTs(prev.updatedAt)
    };
    syncState(updated, true);
    showToast('Swapped Players, Flags & Stats');
  };

  const executeResetScores = () => {
    const prev = latestStateRef.current;
    const updated: ScoreState = {
      ...prev,
      score1: 0,
      score2: 0,
      br1: 0,
      br2: 0,
      appleRed1: 0,
      appleGreen1: 0,
      appleRed2: 0,
      appleGreen2: 0,
      activeShooter: 0 as const,
      timeoutPlayer: 0 as const,
      timeoutStartedAt: 0,
      updatedAt: getNextTs(prev.updatedAt),
      forceReset: true
    };
    syncState(updated, true);
    showToast('Scores & Apples reset to 0');
  };

  const resetScores = () => {
    setConfirmModal({
      isOpen: true,
      title: "Reset Scores & Apples to 0?",
      description: "Both players' frame scores, Green Apples (🍏 Break & Run), and Red Apples (🍎 One Visit Clearance) will be reset to 0. Player names, venue, and match details will remain intact.",
      confirmText: "Reset to 0",
      cancelText: "Cancel",
      isDestructive: true,
      onConfirm: executeResetScores
    });
  };

  const executeResetToDefaults = () => {
    const prev = latestStateRef.current;
    const defaults: ScoreState = {
      name1: 'PLAYER 1',
      name2: 'PLAYER 2',
      nameBold1: true,
      nameBold2: true,
      flag1: '🇿🇼',
      flag2: '🇿🇼',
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
      matchType: 'CHALLENGE MATCH',
      tournament: 'CHALLENGE MATCH',
      stage: '',
      showStage: false,
      venue: 'HARARE, ZIMBABWE',
      pot: '$500',
      showPot: true,
      brand: 'KRAVO PLATNUMZ OFFICIAL',
      room: prev.room || 'platnumz-live-match',
      overlayPosition: 'bottom',
      overlayTheme: 'royal',
      winnerBannerStyle: 'popup',
      activeShooter: 0,
      timeoutPlayer: 0,
      timeoutStartedAt: 0,
      timeoutDurationSec: 300,
      updatedAt: getNextTs(prev.updatedAt),
      forceReset: true
    };
    syncState(defaults, true);
    showToast('Scoreboard reset to default template (0 - 0)');
  };

  const resetToDefaults = () => {
    setConfirmModal({
      isOpen: true,
      title: "Restore Default Match Template?",
      description: "This will reset player names to 'PLAYER 1' & 'PLAYER 2', scores to 0 - 0, Race to 5, Pot to $500, and clear all apple/break counters. Ready to start a fresh match.",
      confirmText: "Restore Defaults",
      cancelText: "Cancel",
      isDestructive: false,
      onConfirm: executeResetToDefaults
    });
  };

  const selectCountryForPlayer = (c: Country, player: 1 | 2) => {
    const prev = latestStateRef.current;
    const key = player === 1 ? 'flag1' : 'flag2';
    const updated: ScoreState = { ...prev, [key]: c.flag, updatedAt: getNextTs(prev.updatedAt) };
    syncState(updated, true);
    showToast(`Player ${player} flag set to ${c.name} ${c.flag}`);
    setTargetPlayerForFlag(null);
  };

  const fetchGitStatus = async () => {
    setGitLoading(true);
    try {
      const res = await fetch('/api/git-status');
      if (res.ok) {
        const data = await res.json();
        setGitStatusData(data);
      }
    } catch (e) {} finally {
      setGitLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'github') fetchGitStatus();
  }, [activeTab]);

  const handleGitPush = async () => {
    if (!githubToken.trim()) {
      alert('Please enter your GitHub Personal Access Token.');
      return;
    }
    setGitLoading(true);
    setGitOutput(null);
    try {
      const res = await fetch('/api/git-push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: githubToken.trim(), branch: 'main' })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setGitOutput({ success: true, message: data.message || 'Push successful!' });
        fetchGitStatus();
      } else {
        setGitOutput({ success: false, message: data.error || 'Push failed.' });
      }
    } catch (e: any) {
      setGitOutput({ success: false, message: e.message || 'Network error.' });
    } finally {
      setGitLoading(false);
    }
  };

  const downloadFile = (filename: 'index.html' | 'overlay.html' | 'README.md' | 'install-linux-mint.sh' | 'platnumz-scoreboard.desktop') => {
    if (filename === 'install-linux-mint.sh' || filename === 'platnumz-scoreboard.desktop') {
      const a = document.createElement('a');
      a.href = `/${filename}`;
      a.download = filename;
      a.click();
      showToast(`Downloaded ${filename}`);
      return;
    }
    fetch('/api/repo-files')
      .then((res) => res.json())
      .then((data) => {
        if (data.success && data.files[filename]) {
          let content = data.files[filename] as string;
          if (filename === 'overlay.html') {
            const activeRoom = (accountSlug || state.room || 'platnumz-live-match')
              .replace(/[^a-zA-Z0-9_-]/g, '')
              .slice(0, 64) || 'platnumz-live-match';
            content = content.replace(
              'const requestedRoom = params.get("channel") || params.get("room") || "platnumz-live-match";',
              `const requestedRoom = params.get("channel") || params.get("room") || "${activeRoom}";`
            );
          }
          const blob = new Blob([content], { type: filename === 'overlay.html' || filename === 'index.html' ? 'text/html;charset=utf-8' : 'text/plain;charset=utf-8' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = filename;
          a.click();
          URL.revokeObjectURL(url);
          showToast(filename === 'overlay.html' ? `Downloaded overlay.html (Room: ${state.room || 'default'})` : `Downloaded ${filename}`);
        }
      });
  };

  const matchFormat: 'race' | 'bestOf' | 'frames' =
    state.matchFormat === 'bestOf' || state.matchFormat === 'frames'
      ? state.matchFormat
      : 'race';
  const totalFrames = (state.score1 || 0) + (state.score2 || 0);
  const raceTarget = Math.max(1, state.raceTo || 5);
  const winThreshold = matchFormat === 'bestOf' ? Math.floor(raceTarget / 2) + 1 : raceTarget;
  const formatLabel =
    matchFormat === 'bestOf'
      ? `Best of ${raceTarget}`
      : matchFormat === 'frames'
        ? `${raceTarget} Frame${raceTarget === 1 ? '' : 's'}`
        : `Race to ${raceTarget}`;
  const isHillHill = matchFormat === 'frames'
    ? totalFrames === raceTarget - 1 && state.score1 === state.score2
    : state.score1 === winThreshold - 1 && state.score2 === winThreshold - 1;
  const isMatchConcluded = matchFormat === 'frames'
    ? totalFrames >= raceTarget
    : state.score1 >= winThreshold || state.score2 >= winThreshold;
  const isDraw = matchFormat === 'frames' && isMatchConcluded && state.score1 === state.score2;
  const winnerIndex: 1 | 2 | null = isMatchConcluded && !isDraw
    ? (matchFormat === 'frames'
        ? (state.score1 > state.score2 ? 1 : 2)
        : (state.score1 >= winThreshold ? 1 : 2))
    : null;
  const winner = winnerIndex === 1 ? state.name1 : (winnerIndex === 2 ? state.name2 : null);
  const runnerUp = winnerIndex === 1 ? state.name2 : (winnerIndex === 2 ? state.name1 : null);
  const winnerFlag = winnerIndex === 1 ? state.flag1 : (winnerIndex === 2 ? state.flag2 : '');
  const runnerUpFlag = winnerIndex === 1 ? state.flag2 : (winnerIndex === 2 ? state.flag1 : '');
  const winnerScore = winnerIndex === 1 ? state.score1 : (winnerIndex === 2 ? state.score2 : 0);
  const runnerUpScore = winnerIndex === 1 ? state.score2 : (winnerIndex === 2 ? state.score1 : 0);
  const frameMargin = Math.abs(state.score1 - state.score2);

  const winRate1 = totalFrames > 0 ? ((state.score1 / totalFrames) * 100).toFixed(1) : '0.0';
  const winRate2 = totalFrames > 0 ? ((state.score2 / totalFrames) * 100).toFixed(1) : '0.0';
  const totalApples1 = (state.appleRed1 || 0) + (state.appleGreen1 || 0);
  const totalApples2 = (state.appleRed2 || 0) + (state.appleGreen2 || 0);
  const effectiveBR1 = (state.appleGreen1 || 0) + (state.br1 || 0);
  const effectiveBR2 = (state.appleGreen2 || 0) + (state.br2 || 0);
  const brRate1 = state.score1 > 0 ? ((effectiveBR1 / state.score1) * 100).toFixed(0) : '0';
  const brRate2 = state.score2 > 0 ? ((effectiveBR2 / state.score2) * 100).toFixed(0) : '0';

  // Automatically trigger post-match report when match concludes
  useEffect(() => {
    if (isMatchConcluded) {
      if (!hasAutoOpenedReportRef.current) {
        hasAutoOpenedReportRef.current = true;
        setShowMatchReportModal(true);
      }
    } else {
      hasAutoOpenedReportRef.current = false;
    }
  }, [isMatchConcluded]);

  const generateReportText = () => {
    const p1Clean = stripNameBoldMarkers(state.name1 || 'PLAYER 1');
    const p2Clean = stripNameBoldMarkers(state.name2 || 'PLAYER 2');
    const winClean = stripNameBoldMarkers(winner || '');
    const runClean = stripNameBoldMarkers(runnerUp || '');
    const title = `🏆 KRAVO PLATNUMZ OFFICIAL — POST-MATCH REPORT`;
    const divider = `══════════════════════════════════════════`;
    const outcome = isMatchConcluded
      ? (isDraw
          ? `🤝 MATCH DRAWN: ${p1Clean} ${state.flag1} (${state.score1}) - (${state.score2}) ${p2Clean} ${state.flag2}`
          : `👑 MATCH WINNER: ${winClean} ${winnerFlag} (${winnerScore} frames)\n🥈 RUNNER-UP: ${runClean} ${runnerUpFlag} (${runnerUpScore} frames)`)
      : `⚔️ CURRENT LEADER: ${state.score1 === state.score2 ? 'Match Tied' : (state.score1 > state.score2 ? p1Clean : p2Clean)} (${Math.max(state.score1, state.score2)} - ${Math.min(state.score1, state.score2)})`;

    const showPotInReport = state.showPot !== false && Boolean((state.pot || '').trim());
    const potLine = showPotInReport ? `\n💰 PRIZE POT: ${(state.pot || '').trim()}` : '';
    const showStageInReport = Boolean(state.showStage) && Boolean((state.stage || '').trim());
    const stageLine = showStageInReport ? `\n🏅 STAGE: ${(state.stage || '').trim()}` : '';

    return `${title}
${divider}
${outcome}
🎯 FINAL SCORE: ${state.score1} - ${state.score2} (${formatLabel})
🎱 TOTAL FRAMES PLAYED: ${totalFrames}
⚡ MARGIN: ${frameMargin} frame${frameMargin === 1 ? '' : 's'}${potLine}
📍 VENUE: ${state.venue || 'Harare, Zimbabwe'}
🏆 EVENT: ${state.tournament || state.matchType || 'Challenge Match'}${stageLine}
${divider}
📊 PLAYER PERFORMANCE STATS:
• ${p1Clean} ${state.flag1}:
  - Frame Win Rate: ${winRate1}% (${state.score1}/${totalFrames} frames won)
  - Break & Runs (🍏 Green Apples): ${effectiveBR1} (${brRate1}% of won frames)
  - One Visit Clearances (🍎 Red Apples): ${state.appleRed1 || 0}
  - Total Clearance Honors: ${totalApples1}

• ${p2Clean} ${state.flag2}:
  - Frame Win Rate: ${winRate2}% (${state.score2}/${totalFrames} frames won)
  - Break & Runs (🍏 Green Apples): ${effectiveBR2} (${brRate2}% of won frames)
  - One Visit Clearances (🍎 Red Apples): ${state.appleRed2 || 0}
  - Total Clearance Honors: ${totalApples2}
${divider}
🎱 Kravo Platnumz Official Cuesport Scoreboard
Generated on: ${new Date().toLocaleString()}`;
  };

  const copyMatchReport = () => {
    const text = generateReportText();
    navigator.clipboard.writeText(text);
    showToast('Copied Post-Match Report to Clipboard!');
  };

  const downloadMatchReport = () => {
    const text = generateReportText();
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const cleanRoom = (state.room || 'match').replace(/[^a-zA-Z0-9_-]/g, '');
    a.download = `kravo-post-match-report-${cleanRoom}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Downloaded Post-Match Report (.txt)');
  };

  const overlayUrl = `${window.location.origin}/overlay.html?room=${encodeURIComponent(state.room)}`;
  const streamlabsOverlayUrl = `${overlayUrl}&streamlabs=1`;
  const isDevPreviewOrigin = typeof window !== 'undefined' && window.location.hostname.startsWith('ais-dev-');

  // Filter countries
  const filteredCountries = WORLD_COUNTRIES.filter((c) => {
    const matchesSearch =
      c.name.toLowerCase().includes(flagSearch.toLowerCase()) ||
      c.code.toLowerCase().includes(flagSearch.toLowerCase());
    const matchesRegion = selectedRegion === 'All' || c.region === selectedRegion;
    return matchesSearch && matchesRegion;
  });

  // Dedicated /u/<slug> Passcode Gate (renders when visiting a created operator account URL before unlock)
  if (accountSlug && !accountUnlocked) {
    return (
      <div className="min-h-screen bg-[#050811] text-slate-100 flex flex-col items-center justify-center p-4 font-sans select-none">
        {toastMessage && (
          <div className="fixed top-3 right-3 left-3 sm:left-auto z-50 bg-amber-400 text-slate-950 font-black px-4 py-2.5 rounded-lg shadow-2xl flex items-center justify-center sm:justify-start gap-2 text-xs sm:text-sm">
            <Check className="w-4 h-4 shrink-0" />
            <span className="truncate">{toastMessage}</span>
          </div>
        )}

        <div className="w-full max-w-md bg-slate-900/95 border border-slate-800 rounded-2xl p-6 sm:p-7 shadow-2xl space-y-5">
          <div className="flex items-center gap-3 border-b border-slate-800 pb-4">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-amber-400 to-amber-500 flex items-center justify-center font-display font-extrabold text-slate-950 text-xl shadow-lg shrink-0">
              P
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-mono uppercase tracking-wider text-amber-400">
                /u/{accountSlug}
              </div>
              <h1 className="font-display text-lg font-extrabold text-white truncate">
                {accountInfo?.brandName || accountInfo?.displayName || 'PLATNUMZ SCOREBOARD'}
              </h1>
            </div>
          </div>

          {accountLoading ? (
            <div className="py-10 text-center space-y-3 text-slate-400">
              <RefreshCw className="w-6 h-6 animate-spin mx-auto text-amber-400" />
              <p className="text-xs font-semibold">Loading operator portal…</p>
            </div>
          ) : accountNotFound ? (
            <div className="space-y-4 text-center py-4">
              <div className="w-12 h-12 rounded-2xl bg-slate-800 border border-slate-700 flex items-center justify-center mx-auto text-slate-400">
                <AlertTriangle className="w-6 h-6 text-amber-400" />
              </div>
              <div className="space-y-1">
                <h2 className="text-base font-black text-white">Account Link Not Found</h2>
                <p className="text-xs text-slate-400 leading-relaxed">
                  No scoreboard account exists at <span className="font-mono text-slate-200">/u/{accountSlug}</span>. Check the URL with your administrator.
                </p>
              </div>
              <button
                type="button"
                onClick={navigateToHome}
                className="w-full py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs transition"
              >
                Go to Main Controller
              </button>
            </div>
          ) : isAccountRevoked ? (
            <div className="space-y-4 py-2">
              <div className="bg-red-950/60 border border-red-500/60 rounded-xl p-4 flex items-start gap-3">
                <ShieldAlert className="w-6 h-6 text-red-400 shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-sm font-black text-white uppercase tracking-wide">
                    Access Suspended
                  </h2>
                  <p className="text-xs text-red-200 mt-1 leading-relaxed">
                    Broadcasting access for <span className="font-mono font-bold">/u/{accountSlug}</span> has been revoked by the administrator.
                  </p>
                  {accountInfo?.revokedReason && (
                    <p className="text-xs text-red-300 mt-2 font-semibold">
                      Note: "{accountInfo.revokedReason}"
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={navigateToHome}
                className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs border border-slate-700 transition"
              >
                Return to Home
              </button>
            </div>
          ) : (
            <form onSubmit={handleUnlockPortal} className="space-y-4">
              <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3.5 space-y-1">
                <div className="text-xs font-black text-white flex items-center gap-2">
                  <Lock className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>Enter Passcode to Open Controller</span>
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Operator: <strong className="text-slate-200">{accountInfo?.displayName}</strong> · OBS Room:{' '}
                  <span className="font-mono text-amber-300">{accountInfo?.slug}</span>
                </p>
              </div>

              <div>
                <label className="text-xs uppercase font-bold text-slate-300 block mb-1.5">
                  Account Passcode
                </label>
                <div className="relative">
                  <input
                    type={showPortalPass ? 'text' : 'password'}
                    autoFocus
                    value={portalPassInput}
                    onChange={(e) => {
                      setPortalPassInput(e.target.value);
                      if (portalAuthError) setPortalAuthError(null);
                    }}
                    placeholder="Enter passcode..."
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl pl-3.5 pr-10 py-2.5 text-white font-mono text-sm outline-none focus:border-amber-400"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPortalPass((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white"
                    title={showPortalPass ? 'Hide passcode' : 'Show passcode'}
                  >
                    {showPortalPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {portalAuthError && (
                <div className="bg-red-950/60 border border-red-500/50 rounded-xl px-3 py-2 text-xs text-red-200 font-semibold">
                  {portalAuthError}
                </div>
              )}

              <button
                type="submit"
                disabled={portalUnlocking}
                className="w-full py-2.5 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 hover:brightness-110 text-slate-950 font-black text-xs shadow-lg shadow-amber-500/20 flex items-center justify-center gap-2 transition active:scale-95 disabled:opacity-60"
              >
                {portalUnlocking ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Unlock className="w-4 h-4" />}
                <span>{portalUnlocking ? 'Verifying…' : 'Unlock Scoreboard Controller'}</span>
              </button>

              <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-500">
                <span>OBS Overlay stays synced automatically</span>
                <button
                  type="button"
                  onClick={navigateToHome}
                  className="text-slate-400 hover:text-amber-300 font-semibold transition"
                >
                  Main Hub →
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#050811] text-slate-100 flex flex-col font-sans select-none overflow-x-hidden">
      {/* Toast popup */}
      {toastMessage && (
        <div className="fixed top-3 right-3 left-3 sm:left-auto z-50 bg-amber-400 text-slate-950 font-black px-4 py-2.5 rounded-lg shadow-2xl flex items-center justify-center sm:justify-start gap-2 text-xs sm:text-sm animate-bounce">
          <Check className="w-4 h-4 shrink-0" />
          <span className="truncate">{toastMessage}</span>
        </div>
      )}

      {/* Offline Toast Indicator */}
      {!isOnline && (
        <div className="fixed bottom-4 left-4 z-50 bg-amber-600 text-white font-bold px-3 py-1.5 rounded-lg text-xs shadow-lg flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
          Offline Mode — Local Cache Active
        </div>
      )}

      {/* iOS Install Guide Modal */}
      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-2xl bg-slate-900 border border-slate-700 p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-white flex items-center gap-2">
                <Smartphone className="w-5 h-5 text-amber-400" /> Install on iPhone / iPad
              </h3>
              <button onClick={() => setShowIOSGuide(false)} className="text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              To install <strong>Platnumz Scoreboard</strong> as a standalone app on your home screen:
            </p>
            <div className="bg-slate-950 p-3 rounded-xl border border-slate-800 space-y-2 text-xs">
              <div className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center font-bold text-[11px] shrink-0">1</span>
                <span>Tap the <strong className="text-white">Share</strong> button <Share2 className="w-3.5 h-3.5 inline text-blue-400" /> in Safari’s bottom toolbar.</span>
              </div>
              <div className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center font-bold text-[11px] shrink-0">2</span>
                <span>Scroll down and tap <strong className="text-white">"Add to Home Screen"</strong>.</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Quick Flag Selector Modal */}
      {targetPlayerForFlag !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-4">
          <div className="w-full max-w-2xl max-h-[88vh] rounded-2xl bg-slate-900 border border-slate-700 p-4 sm:p-5 shadow-2xl flex flex-col space-y-3 sm:space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Globe className="w-5 h-5 text-amber-400" />
                <h3 className="text-base font-black text-white">
                  Select Flag for Player {targetPlayerForFlag}
                </h3>
              </div>
              <button onClick={() => setTargetPlayerForFlag(null)} className="text-slate-400 hover:text-white p-1.5 min-w-[36px] min-h-[36px] flex items-center justify-center">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search countries by name or code..."
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl pl-9 pr-4 py-2.5 sm:py-2 text-base sm:text-xs text-white outline-none focus:border-amber-400"
                  value={flagSearch}
                  onChange={(e) => setFlagSearch(e.target.value)}
                  autoFocus
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 overflow-y-auto max-h-[50vh] p-1">
              {filteredCountries.map((c) => (
                <button
                  key={c.code}
                  onClick={() => selectCountryForPlayer(c, targetPlayerForFlag)}
                  className="bg-slate-950 hover:bg-slate-800 border border-slate-800 hover:border-amber-400/60 rounded-xl p-2.5 flex items-center gap-2.5 text-left transition group active:scale-95"
                >
                  <FlagBadge codeOrFlag={c.code} alt={c.name} size="sm" />
                  <div className="min-w-0 flex-1">
                    <span className="text-xs font-bold text-white block truncate group-hover:text-amber-300">
                      {c.name}
                    </span>
                    <span className="text-[10px] text-slate-400 font-mono">{c.code}</span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* In-App Confirmation Modal (Bypasses iFrame sandbox restrictions) */}
      {confirmModal && confirmModal.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-150">
          <div className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-700 p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className={`w-8 h-8 rounded-lg flex items-center justify-center text-sm font-bold ${confirmModal.isDestructive ? 'bg-red-500/20 text-red-400 border border-red-500/30' : 'bg-amber-500/20 text-amber-400 border border-amber-500/30'}`}>
                  {confirmModal.isDestructive ? '⚠️' : '🔄'}
                </div>
                <h3 className="text-base font-black text-white">
                  {confirmModal.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              {confirmModal.description}
            </p>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white text-xs font-bold transition"
              >
                {confirmModal.cancelText || 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => {
                  const onConf = confirmModal.onConfirm;
                  setConfirmModal(null);
                  onConf();
                }}
                className={`px-4 py-2 rounded-xl text-xs font-black shadow-lg transition active:scale-95 ${
                  confirmModal.isDestructive
                    ? 'bg-red-500 hover:bg-red-400 text-white shadow-red-500/20'
                    : 'bg-gradient-to-r from-amber-400 to-amber-500 hover:brightness-110 text-slate-950 shadow-amber-500/20'
                }`}
              >
                {confirmModal.confirmText || 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* POST-MATCH SUMMARY REPORT MODAL */}
      {showMatchReportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-3 sm:p-4 animate-in fade-in duration-200">
          <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-2xl bg-gradient-to-b from-slate-900 via-[#071328] to-slate-950 border-2 border-amber-400/60 p-4 sm:p-6 shadow-2xl space-y-4">
            
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-amber-500/30 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-400 flex items-center justify-center text-slate-950 font-black shadow-md shadow-amber-500/30">
                  <Trophy className="w-5 h-5 text-slate-950" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-display text-lg sm:text-xl font-extrabold text-white tracking-wide uppercase">POST-MATCH SUMMARY REPORT</h3>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded uppercase ${isMatchConcluded ? 'bg-amber-400 text-slate-950 shadow-sm' : 'bg-slate-800 text-slate-300 border border-slate-700'}`}>
                      {isMatchConcluded ? 'Official Result' : 'In Progress'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    {state.tournament || state.matchType || 'Challenge Match'}
                    {state.showStage && (state.stage || '').trim() ? ` · ${(state.stage || '').trim()}` : ''} · {state.venue || 'Harare, Zimbabwe'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowMatchReportModal(false)}
                className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 transition"
                title="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Winner / Status Hero Card */}
            <div className="relative rounded-2xl p-4 sm:p-5 bg-gradient-to-br from-[#0c224a] via-[#081836] to-[#040e21] border border-amber-400/40 shadow-xl text-center overflow-hidden">
              <div className="absolute -top-10 -right-10 w-32 h-32 bg-amber-400/10 rounded-full blur-2xl pointer-events-none" />
              
              {isMatchConcluded ? (
                isDraw ? (
                  <div className="space-y-2">
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-400/20 border border-amber-400/40 text-amber-300 text-xs font-black tracking-wider uppercase">
                      🤝 MATCH DRAWN
                    </div>
                    <h2 className="font-display text-3xl sm:text-4xl font-extrabold text-white tracking-wide uppercase">
                      {state.score1} - {state.score2} DRAW
                    </h2>
                    <div className="text-xs text-slate-300 font-medium">
                      Level after <strong className="text-amber-300 tabular-nums">{totalFrames}</strong> frames played
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-400/20 border border-amber-400/40 text-amber-300 text-xs font-black tracking-wider uppercase">
                      👑 MATCH WINNER
                    </div>
                    <div className="flex items-center justify-center gap-2.5">
                      <FlagBadge codeOrFlag={winnerFlag} alt={winner || ''} size="md" />
                      <h2 className="font-display text-3xl sm:text-4xl font-extrabold text-white tracking-wide uppercase">
                        {stripNameBoldMarkers(winner || '')}
                      </h2>
                    </div>
                    <div className="text-xs text-slate-300 font-medium">
                      Defeated <strong className="text-white">{stripNameBoldMarkers(runnerUp || '')}</strong> by <strong className="text-amber-300 tabular-nums">+{frameMargin} frame{frameMargin === 1 ? '' : 's'}</strong>
                    </div>
                  </div>
                )
              ) : (
                <div className="space-y-1">
                  <div className="text-xs text-slate-400 font-bold uppercase tracking-wider">LIVE MATCH STANDINGS</div>
                  <div className="font-display text-2xl sm:text-3xl font-extrabold text-white tracking-wide uppercase">
                    {state.score1 > state.score2 ? `${stripNameBoldMarkers(state.name1)} Leads` : state.score2 > state.score1 ? `${stripNameBoldMarkers(state.name2)} Leads` : 'Match Tied'}
                  </div>
                </div>
              )}

              {/* Large Score Capsule & Format */}
              <div className="mt-3.5 inline-flex items-center gap-3 sm:gap-4 bg-slate-950/80 border border-slate-700/70 rounded-2xl px-5 py-2.5 shadow-inner">
                <div className="text-center">
                  <span className="text-[10px] text-slate-400 font-bold block truncate max-w-[100px]">{stripNameBoldMarkers(state.name1)}</span>
                  <span className="font-display text-3xl sm:text-4xl font-extrabold text-white tabular-nums leading-none">{state.score1}</span>
                </div>
                <div className="text-center px-1">
                  <span className="font-display text-xs font-extrabold text-amber-400 block tracking-widest uppercase">VS</span>
                  <span className="font-display text-xs text-slate-200 font-extrabold uppercase tracking-wider tabular-nums">{formatLabel}</span>
                </div>
                <div className="text-center">
                  <span className="text-[10px] text-slate-400 font-bold block truncate max-w-[100px]">{stripNameBoldMarkers(state.name2)}</span>
                  <span className="font-display text-3xl sm:text-4xl font-extrabold text-white tabular-nums leading-none">{state.score2}</span>
                </div>
              </div>

              {/* Quick Meta Pills */}
              <div className="flex flex-wrap items-center justify-center gap-2 mt-3 text-[11px] font-bold text-slate-300">
                <span className="bg-slate-900/90 border border-slate-700/80 px-2.5 py-1 rounded-lg">
                  🎱 Total Frames: <strong className="text-amber-300 font-mono">{totalFrames}</strong>
                </span>
                {state.showPot !== false && Boolean((state.pot || '').trim()) && (
                  <span className="bg-slate-900/90 border border-slate-700/80 px-2.5 py-1 rounded-lg">
                    💰 Pot: <strong className="text-emerald-300">{state.pot}</strong>
                  </span>
                )}
                {isHillHill && (
                  <span className="bg-red-950/80 border border-red-500/60 px-2.5 py-1 rounded-lg text-red-300">
                    ⚡ Hill-Hill Thriller
                  </span>
                )}
              </div>
            </div>

            {/* Head-to-Head Performance Comparison Table */}
            <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 space-y-3.5 shadow-lg">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                <div className="flex items-center gap-1.5 text-xs font-black uppercase text-amber-400 tracking-wider">
                  <BarChart2 className="w-4 h-4 text-amber-400" /> Head-to-Head Performance Metrics
                </div>
                <span className="text-[10px] text-slate-400">Official Match Statistics</span>
              </div>

              {/* Player Columns Comparison */}
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-center text-xs">
                {/* P1 Name */}
                <div className="flex items-center justify-center gap-1.5 font-black text-white truncate">
                  <FlagBadge codeOrFlag={state.flag1} alt={stripNameBoldMarkers(state.name1)} size="sm" />
                  <span className="truncate">{stripNameBoldMarkers(state.name1)}</span>
                </div>
                <div className="text-[10px] font-bold text-slate-500 uppercase px-2">METRIC</div>
                {/* P2 Name */}
                <div className="flex items-center justify-center gap-1.5 font-black text-white truncate">
                  <span className="truncate">{stripNameBoldMarkers(state.name2)}</span>
                  <FlagBadge codeOrFlag={state.flag2} alt={stripNameBoldMarkers(state.name2)} size="sm" />
                </div>
              </div>

              {/* Stat Row 1: Frames Won */}
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5 sm:gap-2 bg-slate-950/60 rounded-xl p-2 sm:p-2.5 border border-slate-800/80">
                <div className="text-center font-black text-base font-mono tabular-nums text-white">{state.score1}</div>
                <div className="text-[10px] sm:text-[11px] font-bold text-slate-400 uppercase text-center min-w-[85px] sm:min-w-[120px]">Frames Won</div>
                <div className="text-center font-black text-base font-mono tabular-nums text-white">{state.score2}</div>
              </div>

              {/* Stat Row 2: Win Rate % with Bar */}
              <div className="space-y-1.5 bg-slate-950/60 rounded-xl p-2 sm:p-2.5 border border-slate-800/80">
                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5 sm:gap-2">
                  <div className="text-center font-black font-mono tabular-nums text-sm text-slate-200">{winRate1}%</div>
                  <div className="text-[10px] sm:text-[11px] font-bold text-slate-400 uppercase text-center min-w-[85px] sm:min-w-[120px]">Frame Win Rate</div>
                  <div className="text-center font-black font-mono tabular-nums text-sm text-slate-200">{winRate2}%</div>
                </div>
                {/* Visual Ratio Bar */}
                <div className="h-2 w-full bg-slate-800 rounded-full overflow-hidden flex">
                  <div
                    style={{ width: `${Math.max(5, Math.min(95, totalFrames > 0 ? (state.score1 / totalFrames) * 100 : 50))}%` }}
                    className="bg-gradient-to-r from-slate-300 to-slate-100 h-full transition-all duration-500"
                  />
                  <div
                    style={{ width: `${Math.max(5, Math.min(95, totalFrames > 0 ? (state.score2 / totalFrames) * 100 : 50))}%` }}
                    className="bg-gradient-to-r from-amber-400 to-amber-500 h-full transition-all duration-500"
                  />
                </div>
              </div>

              {/* Stat Row 3: Break & Runs (Green Apples 🍏) */}
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5 sm:gap-2 bg-slate-950/60 rounded-xl p-2 sm:p-2.5 border border-slate-800/80">
                <div className="text-center font-black text-sm font-mono tabular-nums text-emerald-400">
                  🍏 {effectiveBR1} <span className="font-sans text-[10px] text-slate-400 block sm:inline font-normal">({brRate1}% of wins)</span>
                </div>
                <div className="text-[10px] sm:text-[11px] font-bold text-slate-400 uppercase text-center min-w-[92px] sm:min-w-[130px]">Break & Runs (🍏)</div>
                <div className="text-center font-black text-sm font-mono tabular-nums text-emerald-400">
                  🍏 {effectiveBR2} <span className="font-sans text-[10px] text-slate-400 block sm:inline font-normal">({brRate2}% of wins)</span>
                </div>
              </div>

              {/* Stat Row 4: One Visit Clearances (Red Apples 🍎) */}
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5 sm:gap-2 bg-slate-950/60 rounded-xl p-2 sm:p-2.5 border border-slate-800/80">
                <div className="text-center font-black text-sm font-mono tabular-nums text-red-400">🍎 {state.appleRed1 || 0}</div>
                <div className="text-[10px] sm:text-[11px] font-bold text-slate-400 uppercase text-center min-w-[92px] sm:min-w-[130px]">One Visit (🍎)</div>
                <div className="text-center font-black text-sm font-mono tabular-nums text-red-400">🍎 {state.appleRed2 || 0}</div>
              </div>

              {/* Stat Row 5: Total Apple Honors */}
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5 sm:gap-2 bg-slate-950 rounded-xl p-2 sm:p-2.5 border border-slate-800">
                <div className="text-center font-black text-sm text-white font-mono tabular-nums">{totalApples1}</div>
                <div className="text-[10px] sm:text-[11px] font-bold text-slate-300 uppercase text-center min-w-[92px] sm:min-w-[130px]">Total Apples</div>
                <div className="text-center font-black text-sm text-white font-mono tabular-nums">{totalApples2}</div>
              </div>
            </div>

            {/* Performance Awards / Highlights */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-2.5 text-center">
                <div className="text-[10px] uppercase font-bold text-slate-400">Match MVP</div>
                <div className="text-xs font-black text-amber-300 truncate mt-0.5">
                  🏆 {winner || 'In Contention'}
                </div>
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-xl p-2.5 text-center">
                <div className="text-[10px] uppercase font-bold text-slate-400">One Visit Leader</div>
                <div className="text-xs font-black text-red-300 truncate mt-0.5">
                  🍎 {(state.appleRed1 || 0) > (state.appleRed2 || 0) ? state.name1 : (state.appleRed2 || 0) > (state.appleRed1 || 0) ? state.name2 : (state.appleRed1 || 0) > 0 ? 'Tied Honors' : 'None Awarded'}
                </div>
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-xl p-2.5 text-center">
                <div className="text-[10px] uppercase font-bold text-slate-400">Break & Run Ace</div>
                <div className="text-xs font-black text-emerald-300 truncate mt-0.5">
                  🍏 {effectiveBR1 > effectiveBR2 ? state.name1 : effectiveBR2 > effectiveBR1 ? state.name2 : effectiveBR1 > 0 ? 'Tied' : 'None'}
                </div>
              </div>
            </div>

            {/* Action Buttons Toolbar */}
            <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                {/* Copy WhatsApp / Social report */}
                <button
                  type="button"
                  onClick={copyMatchReport}
                  className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:brightness-110 text-slate-950 font-black text-xs shadow-md flex items-center gap-1.5 transition active:scale-95"
                  title="Copy formatted text to paste into WhatsApp, Facebook, or SMS"
                >
                  <Copy className="w-3.5 h-3.5" /> Copy WhatsApp Report
                </button>

                {/* Download Text Report */}
                <button
                  type="button"
                  onClick={downloadMatchReport}
                  className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs border border-slate-700 flex items-center gap-1.5 transition active:scale-95"
                >
                  <Download className="w-3.5 h-3.5" /> Download (.txt)
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowMatchReportModal(false);
                    resetToDefaults();
                  }}
                  className="px-3 py-2 rounded-xl bg-slate-800/70 hover:bg-slate-800 text-slate-300 hover:text-white font-bold text-xs transition"
                >
                  New Match
                </button>

                <button
                  type="button"
                  onClick={() => setShowMatchReportModal(false)}
                  className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs shadow-md transition active:scale-95"
                >
                  Done
                </button>
              </div>
            </div>

          </div>
        </div>
      )}

      {/* Top Header (Compact sticky bar on mobile, full sticky chrome on desktop) */}
      <header className="bg-slate-900/95 border-b border-slate-800/80 px-3 sm:px-4 py-2 sticky top-0 z-40 backdrop-blur-md">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-slate-800 border border-slate-700 flex items-center justify-center font-display font-extrabold text-amber-400 text-base shadow-sm shrink-0">
              P
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="font-display text-base sm:text-lg font-extrabold tracking-wide text-white truncate leading-none">
                  PLATNUMZ SCOREBOARD
                </h1>
              </div>
              <p className="hidden sm:block text-[10px] text-slate-400 truncate mt-0.5">Pro Cuesport · Master Controller &amp; OBS Synchronizer</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Real-time sync status & manual reconnect button (visible on mobile and desktop) */}
            <button
              type="button"
              onClick={() => {
                syncEngineRef.current?.reconnectNow();
                showToast('Reconnecting real-time sync channels…');
              }}
              title="Tap to refresh & reconnect real-time sync channels"
              className="flex items-center gap-1.5 px-2 sm:px-2.5 py-1 min-h-[32px] sm:min-h-0 rounded-full bg-slate-950 hover:bg-slate-800 border border-slate-800 text-[10px] sm:text-[11px] font-semibold transition active:scale-95"
            >
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  syncStatus === 'connected'
                    ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]'
                    : syncStatus === 'syncing'
                    ? 'bg-amber-400 animate-pulse'
                    : 'bg-rose-500 shadow-[0_0_8px_#f43f5e]'
                }`}
              />
              <span className="text-slate-300 sm:hidden">
                {syncStatus === 'connected' ? 'Live' : syncStatus === 'syncing' ? 'Sync…' : 'Offline'}
              </span>
              <span className="text-slate-300 hidden sm:inline">
                {syncStatus === 'connected' ? 'Live Synced' : syncStatus === 'syncing' ? 'Syncing…' : 'Offline'}
              </span>
            </button>

            {/* Post-Match Report button */}
            <button
              onClick={() => setShowMatchReportModal(true)}
              className={`min-h-[36px] sm:min-h-0 px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition border ${
                isMatchConcluded
                  ? 'bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 border-amber-300 font-black shadow-md shadow-amber-500/20 animate-pulse'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
              }`}
              title="View Post-Match Summary Report & Performance Statistics"
            >
              <BarChart2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Match Report</span>
              {isMatchConcluded && '🏆'}
            </button>

            {/* Account Portal Badge (when on /u/<slug>) OR Admin Quick Badge (when unlocked on /) */}
            {accountSlug && accountInfo ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setActiveTab('account')}
                  className="min-h-[36px] sm:min-h-0 flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-amber-500/40 text-amber-300 text-xs font-bold transition"
                  title={`Dedicated Account: /u/${accountInfo.slug}`}
                >
                  <Key className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline truncate max-w-[120px]">{accountInfo.displayName}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    lockAccount();
                    showToast('Controller locked');
                  }}
                  className="min-h-[36px] sm:min-h-0 flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold transition"
                  title="Lock this account controller"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Lock</span>
                </button>
              </div>
            ) : adminUnlocked ? (
              <button
                type="button"
                onClick={() => setActiveTab('admin')}
                className="min-h-[36px] sm:min-h-0 flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-950/70 hover:bg-rose-900/80 border border-rose-500/40 text-rose-200 text-xs font-bold transition"
                title="Admin Hub Unlocked"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-rose-400" />
                <span className="hidden sm:inline">Admin Active</span>
              </button>
            ) : null}

            {/* Sound toggle */}
            <button
              onClick={() => {
                setSoundEnabled(!soundEnabled);
                showToast(soundEnabled ? 'Muted' : 'Sound Enabled');
              }}
              className="min-w-[36px] min-h-[36px] sm:min-w-0 sm:min-h-0 p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition flex items-center justify-center"
              title="Toggle Audio Feedback"
            >
              {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Scrollable Navigation Tab Strip */}
      <nav aria-label="Scoreboard Sections" className="bg-slate-900/75 border-b border-slate-800/80 px-3 sm:px-4 py-2">
        <div className="max-w-4xl mx-auto flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          <button
            onClick={() => setActiveTab('controller')}
            className={`whitespace-nowrap shrink-0 min-h-[38px] sm:min-h-0 px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
              activeTab === 'controller'
                ? 'bg-amber-400 text-slate-950 font-black shadow'
                : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
            }`}
          >
            <Gamepad2 className="w-3.5 h-3.5" /> Score Controller
          </button>

          <button
            onClick={() => setActiveTab('preview')}
            className={`whitespace-nowrap shrink-0 min-h-[38px] sm:min-h-0 px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
              activeTab === 'preview'
                ? 'bg-amber-400 text-slate-950 font-black shadow'
                : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
            }`}
          >
            <Tv className="w-3.5 h-3.5" /> Live OBS Preview
          </button>

          <button
            onClick={() => setActiveTab('account')}
            className={`whitespace-nowrap shrink-0 min-h-[38px] sm:min-h-0 px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
              activeTab === 'account'
                ? 'bg-amber-400 text-slate-950 font-black shadow'
                : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" /> Channel &amp; Branding
          </button>

          {!accountSlug && (
            <button
              onClick={() => setActiveTab('admin')}
              className={`whitespace-nowrap shrink-0 min-h-[38px] sm:min-h-0 px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
                activeTab === 'admin'
                  ? 'bg-rose-600 text-white font-black shadow-lg shadow-rose-600/30'
                  : 'text-rose-400 hover:text-white hover:bg-rose-950/60 border border-rose-500/30'
              }`}
            >
              <Shield className="w-3.5 h-3.5 text-rose-400" /> Admin Hub
            </button>
          )}

          <button
            onClick={() => setActiveTab('flags')}
            className={`whitespace-nowrap shrink-0 min-h-[38px] sm:min-h-0 px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
              activeTab === 'flags'
                ? 'bg-amber-400 text-slate-950 font-black shadow'
                : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
            }`}
          >
            <Globe className="w-3.5 h-3.5" /> All World Flags ({WORLD_COUNTRIES.length})
          </button>

          <button
            onClick={() => setActiveTab('install')}
            className={`whitespace-nowrap shrink-0 min-h-[38px] sm:min-h-0 px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
              activeTab === 'install'
                ? 'bg-amber-400 text-slate-950 font-black shadow'
                : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
            }`}
          >
            <Monitor className="w-3.5 h-3.5" /> Standalone &amp; Linux Mint
          </button>

          {!accountSlug && (
            <button
              onClick={() => setActiveTab('github')}
              className={`whitespace-nowrap shrink-0 min-h-[38px] sm:min-h-0 px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
                activeTab === 'github'
                  ? 'bg-amber-400 text-slate-950 font-black shadow'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
              }`}
            >
              <Github className="w-3.5 h-3.5" /> GitHub Sync
            </button>
          )}
        </div>
      </nav>

      {/* Main Container */}
      <main className="flex-1 max-w-4xl w-full mx-auto p-3 sm:p-4 space-y-3.5">

        {/* REVOKED ACCESS WARNING BANNER */}
        {isAccountRevoked && (
          <div className="bg-gradient-to-r from-red-950 via-rose-950 to-red-950 border-2 border-red-500 rounded-2xl p-4 shadow-2xl flex items-start sm:items-center gap-3.5 text-red-100 animate-in fade-in">
            <div className="w-10 h-10 rounded-xl bg-red-600 flex items-center justify-center text-white font-black shadow-lg shadow-red-600/40 shrink-0">
              <ShieldAlert className="w-6 h-6 text-white" />
            </div>
            <div className="flex-1 text-left">
              <div className="flex items-center gap-2">
                <span className="text-[10px] bg-red-500 text-white font-black px-2 py-0.5 rounded-full uppercase tracking-wider">
                  BROADCAST ACCESS SUSPENDED
                </span>
              </div>
              <p className="text-xs text-red-200 mt-1 leading-relaxed">
                Publishing privileges for this account URL have been suspended by the administrator.
                {accountInfo?.revokedReason ? (
                  <span className="font-semibold block text-red-300 mt-0.5">Reason: "{accountInfo.revokedReason}"</span>
                ) : null}
              </p>
            </div>
          </div>
        )}

        {/* WINNER / DRAW ALERT & POST-MATCH REPORT CALLOUT */}
        {isMatchConcluded && (
          <div className="bg-gradient-to-r from-amber-500/20 via-amber-500/30 to-amber-500/20 border-2 border-amber-400 rounded-2xl p-3 sm:p-3.5 shadow-xl flex flex-col sm:flex-row items-center justify-between gap-3 animate-in fade-in">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-400 flex items-center justify-center text-slate-950 font-black shadow-lg shadow-amber-500/30 shrink-0">
                <Trophy className="w-6 h-6 text-slate-950" />
              </div>
              <div className="text-left">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] bg-amber-400 text-slate-950 font-black px-2 py-0.5 rounded-full uppercase tracking-wider">
                    MATCH CONCLUDED
                  </span>
                  <span className="text-xs text-amber-200 font-bold">
                    {totalFrames} Total Frames · Final Score: {state.score1} - {state.score2}
                  </span>
                </div>
                <div className="text-base sm:text-lg font-black text-white">
                  {isDraw
                    ? `MATCH DRAWN (${state.score1} - ${state.score2})`
                    : `${stripNameBoldMarkers(winner || '')} WINS THE MATCH!`}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowMatchReportModal(true)}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 hover:brightness-110 text-slate-950 font-black text-xs shadow-lg shadow-amber-500/30 flex items-center gap-1.5 transition active:scale-95 shrink-0"
            >
              <BarChart2 className="w-4 h-4" /> View Post-Match Report
            </button>
          </div>
        )}

        {/* HILL-HILL ALERT */}
        {isHillHill && (
          <div className="bg-red-950/80 border border-red-500 rounded-lg p-2 text-center shadow-md">
            <span className="inline-flex items-center gap-1.5 text-red-400 font-black text-xs tracking-wider uppercase animate-pulse">
              <Flame className="w-3.5 h-3.5 fill-red-500" />
              ⚡ HILL - HILL DECIDING FRAME ⚡
              <Flame className="w-3.5 h-3.5 fill-red-500" />
            </span>
          </div>
        )}

        {/* ACTIVE TIMEOUT ALERT BANNER */}
        {(state.timeoutPlayer || 0) > 0 && (
          <div className="bg-gradient-to-r from-orange-950/90 via-red-950/85 to-orange-950/90 border border-orange-400/70 rounded-xl p-3 shadow-lg flex flex-col sm:flex-row items-center justify-between gap-2.5">
            <div className="flex items-center gap-3 text-left w-full sm:w-auto">
              <div className="w-9 h-9 rounded-lg bg-orange-500/20 border border-orange-400/50 flex items-center justify-center shrink-0">
                <Clock className="w-5 h-5 text-orange-300" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-black uppercase tracking-wider text-orange-200">
                    PLAYERS ON TIMEOUT
                  </span>
                  <span className="font-mono tabular-nums text-sm font-black text-white bg-slate-950/80 border border-orange-400/40 px-2 py-0.5 rounded-md">
                    {formatTimeoutDisplay()}
                  </span>
                </div>
                <p className="text-[11px] text-orange-200/80 mt-0.5">
                  Match is paused for both players — broadcast overlay is displaying the active timeout notice.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setTimeoutState(0)}
              className="w-full sm:w-auto min-h-[40px] sm:min-h-0 px-4 py-1.5 rounded-lg bg-orange-400 hover:bg-orange-300 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5 shadow transition active:scale-95 shrink-0"
            >
              <Play className="w-3.5 h-3.5 fill-slate-950" /> Resume Match
            </button>
          </div>
        )}

        {/* TAB 1: SCORE CONTROLLER */}
        {activeTab === 'controller' && (
          <div className="space-y-3.5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">

              {/* PLAYER 1 CARD */}
              <div
                className={`rounded-2xl p-3.5 sm:p-4 shadow-xl relative transition-all duration-200 border ${
                  (state.timeoutPlayer || 0) > 0
                    ? 'bg-gradient-to-b from-[#241712] via-[#131826] to-[#08101e] border-orange-400/80 ring-1 ring-orange-400/35'
                    : state.activeShooter === 1
                    ? 'bg-gradient-to-b from-[#172c54] via-[#0e1f3d] to-[#081224] border-amber-400 ring-2 ring-amber-400/50 shadow-[0_0_26px_rgba(251,191,36,0.2)]'
                    : state.activeShooter === 2
                    ? 'bg-slate-900/80 border-slate-800/80 opacity-85'
                    : 'bg-slate-900/95 border-slate-800'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <div className="flex items-center gap-2">
                    <span
                      className={`font-display text-xs uppercase font-extrabold tracking-wider ${
                        (state.timeoutPlayer || 0) > 0
                          ? 'text-orange-300'
                          : state.activeShooter === 1
                          ? 'text-amber-300'
                          : 'text-slate-400'
                      }`}
                    >
                      PLAYER 1
                    </span>
                    {state.activeShooter === 1 && !(state.timeoutPlayer && state.timeoutPlayer > 0) && (
                      <span
                        key={`on-table-p1-${state.activeShooter}`}
                        className="on-table-badge-pulse inline-flex items-center gap-1 bg-amber-400 text-slate-950 font-display text-[11px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded shadow-md"
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-red-600 animate-pulse" />
                        ON TABLE
                      </span>
                    )}
                    {(state.timeoutPlayer || 0) > 0 && (
                      <span className="inline-flex items-center gap-1 bg-orange-500 text-slate-950 font-display text-[11px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded shadow-md">
                        <Clock className="w-3 h-3" />
                        ON TIMEOUT · <span className="font-mono tabular-nums">{formatTimeoutDisplay()}</span>
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setTimeoutState(3)}
                      className={`min-h-[34px] sm:min-h-0 text-[11px] sm:text-[10px] px-2.5 py-1 sm:py-0.5 rounded-md font-bold transition flex items-center gap-1 active:scale-95 border whitespace-nowrap ${
                        (state.timeoutPlayer || 0) > 0
                          ? 'bg-orange-500/25 hover:bg-orange-500/35 text-orange-200 border-orange-400/70'
                          : 'bg-slate-800/90 hover:bg-orange-500/15 text-slate-300 hover:text-orange-200 border-slate-700 hover:border-orange-400/50'
                      }`}
                      title={(state.timeoutPlayer || 0) > 0 ? 'End Timeout for Both Players' : 'Take Timeout (Applies to Both Players)'}
                    >
                      <Clock className="w-3 h-3 sm:w-2.5 sm:h-2.5 text-orange-400" />
                      {(state.timeoutPlayer || 0) > 0 ? 'End Timeout' : 'Timeout'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveShooter(1)}
                      className={`min-h-[34px] sm:min-h-0 text-[11px] sm:text-[10px] px-2.5 py-1 sm:py-0.5 rounded-md font-bold transition flex items-center gap-1 active:scale-95 border whitespace-nowrap ${
                        state.activeShooter === 1
                          ? 'bg-amber-400/20 hover:bg-red-500/20 text-amber-200 hover:text-red-200 border-amber-400/60 hover:border-red-400/60'
                          : 'bg-slate-800/90 hover:bg-amber-500/15 text-slate-300 hover:text-amber-200 border-slate-700 hover:border-amber-400/50'
                      }`}
                      title={state.activeShooter === 1 ? 'Click to remove ON TABLE indicator (Hotkey 1 or 0)' : 'Mark Player 1 as active shooter ON TABLE (Hotkey 1)'}
                    >
                      {state.activeShooter === 1 ? (
                        <>
                          <X className="w-3 h-3 sm:w-2.5 sm:h-2.5" /> Clear On Table
                        </>
                      ) : (
                        <>
                          <Zap className="w-3 h-3 sm:w-2.5 sm:h-2.5 text-amber-400" /> Set On Table
                        </>
                      )}
                    </button>
                    <button
                      onClick={() => setTargetPlayerForFlag(1)}
                      className="min-h-[34px] sm:min-h-0 text-[11px] sm:text-[10px] text-slate-200 hover:text-white bg-slate-800/90 hover:bg-slate-700 px-2.5 sm:px-2 py-1 sm:py-0.5 rounded-md border border-slate-700 font-semibold transition flex items-center gap-1 whitespace-nowrap"
                    >
                      Change Flag <Globe className="w-3 h-3 sm:w-2.5 sm:h-2.5 text-slate-400" />
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2 mb-1.5">
                  <button
                    type="button"
                    onClick={() => setTargetPlayerForFlag(1)}
                    className="p-0.5 rounded-md hover:ring-2 hover:ring-slate-400 transition shrink-0"
                    title="Click to change flag"
                  >
                    <FlagBadge codeOrFlag={state.flag1} size="md" alt="P1 Flag" />
                  </button>
                  <input
                    ref={name1InputRef}
                    className={`flex-1 min-w-0 bg-slate-950/80 border border-slate-700/80 rounded-lg px-3 py-1.5 font-display text-xl sm:text-2xl tracking-wide text-white outline-none focus:border-amber-400 transition ${
                      state.nameBold1 === false && !/\*\*[^*]+\*\*/.test(state.name1 || '')
                        ? 'font-semibold'
                        : 'font-extrabold'
                    }`}
                    value={state.name1}
                    onChange={(e) => {
                      const prev = latestStateRef.current;
                      const updated = { ...prev, name1: e.target.value, updatedAt: getNextTs(prev.updatedAt) };
                      syncState(updated, false);
                    }}
                    onBlur={() => flushSync(false)}
                    placeholder="PLAYER 1 NAME"
                  />
                </div>

                {/* Name Boldness Controls (Whole Name or Selected/Word Part) */}
                <div className="flex flex-wrap items-center justify-between gap-1.5 mb-2.5 px-0.5">
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-1">
                    <span className="text-[10px] sm:text-[9px] uppercase font-bold text-slate-400 mr-0.5">Name:</span>
                    <button
                      type="button"
                      onClick={() => applyNameBoldMode(1, 'all')}
                      className={`min-h-[30px] sm:min-h-0 text-[11px] sm:text-[10px] px-2 sm:px-1.5 py-1 sm:py-0.5 rounded border font-bold transition ${
                        state.nameBold1 !== false && !/\*\*[^*]+\*\*/.test(state.name1 || '')
                          ? 'bg-slate-200 text-slate-950 border-slate-200'
                          : 'bg-slate-900/80 text-slate-300 border-slate-700 hover:text-white'
                      }`}
                      title="Make entire name bold"
                    >
                      All Bold
                    </button>
                    <button
                      type="button"
                      onClick={() => applyNameBoldMode(1, 'normal')}
                      className={`min-h-[30px] sm:min-h-0 text-[11px] sm:text-[10px] px-2 sm:px-1.5 py-1 sm:py-0.5 rounded border font-medium transition ${
                        state.nameBold1 === false && !/\*\*[^*]+\*\*/.test(state.name1 || '')
                          ? 'bg-slate-200 text-slate-950 border-slate-200 font-bold'
                          : 'bg-slate-900/80 text-slate-300 border-slate-700 hover:text-white'
                      }`}
                      title="Make entire name regular weight"
                    >
                      Normal
                    </button>
                    <button
                      type="button"
                      onClick={() => applyNameBoldMode(1, 'first')}
                      className="min-h-[30px] sm:min-h-0 text-[11px] sm:text-[10px] px-2 sm:px-1.5 py-1 sm:py-0.5 rounded border bg-slate-900/80 hover:bg-slate-800 text-slate-300 hover:text-white border-slate-700 font-semibold transition"
                      title="Bold only the 1st word"
                    >
                      1st Word
                    </button>
                    <button
                      type="button"
                      onClick={() => applyNameBoldMode(1, 'last')}
                      className="min-h-[30px] sm:min-h-0 text-[11px] sm:text-[10px] px-2 sm:px-1.5 py-1 sm:py-0.5 rounded border bg-slate-900/80 hover:bg-slate-800 text-slate-300 hover:text-white border-slate-700 font-semibold transition"
                      title="Bold only the last word"
                    >
                      Last Word
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => applyNameBoldMode(1, 'selection')}
                      className="min-h-[30px] sm:min-h-0 text-[11px] sm:text-[10px] px-2 sm:px-1.5 py-1 sm:py-0.5 rounded border bg-slate-900/80 hover:bg-slate-800 text-slate-200 border-slate-700 font-bold transition"
                      title="Highlight any part of the name above and click to toggle bold on just that part (or wrap with **text**)"
                    >
                      B Selected
                    </button>
                  </div>
                  {(/\*\*[^*]+\*\*/.test(state.name1 || '') || state.nameBold1 === false) && (
                    <span className="text-[10px] text-slate-400 uppercase tracking-wide truncate max-w-full">
                      Overlay: {renderFormattedNameJSX(state.name1 || 'PLAYER 1', state.nameBold1 !== false)}
                    </span>
                  )}
                </div>

                {/* Integrated Compact Horizontal Score Row */}
                <div className="bg-slate-950/60 rounded-xl border border-white/5 p-2 mb-2.5">
                  <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5 sm:gap-2">
                    {/* -1 Button */}
                    <button
                      onClick={() => updateScore(1, -1)}
                      className="h-14 sm:h-16 rounded-lg bg-slate-800/90 hover:bg-slate-700 text-slate-200 font-bold text-xs sm:text-sm flex flex-col items-center justify-center gap-0.5 transition active:scale-95 border border-slate-700 px-1.5"
                      title="Decrease Score (Hotkey A)"
                    >
                      <div className="flex items-center gap-1 whitespace-nowrap">
                        <Minus className="w-4 h-4 shrink-0" /> <span>−1 Frame</span>
                      </div>
                      <kbd className="hidden sm:inline-block text-[9px] text-slate-400 bg-slate-900/80 px-1 py-0.2 rounded font-mono">Key A</kbd>
                    </button>

                    {/* Score Number Display */}
                    <div className="px-3.5 sm:px-7 py-1.5 text-center bg-slate-900/90 rounded-lg border border-slate-700/60 shadow-inner min-w-[72px] sm:min-w-[94px]">
                      <div className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight text-white tabular-nums leading-none">
                        {state.score1}
                      </div>
                      <div className="text-[9px] uppercase tracking-wider text-slate-400 font-bold mt-1">Frames</div>
                    </div>

                    {/* +1 Button */}
                    <button
                      onClick={() => updateScore(1, 1)}
                      className="h-14 sm:h-16 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 hover:brightness-110 text-slate-950 font-black text-xs sm:text-sm flex flex-col items-center justify-center gap-0.5 shadow-md shadow-amber-500/20 transition active:scale-95 px-1.5"
                      title="Increase Score (Hotkey Q)"
                    >
                      <div className="flex items-center gap-1 whitespace-nowrap">
                        <Plus className="w-4 h-4 shrink-0" /> <span>+1 Frame</span>
                      </div>
                      <kbd className="hidden sm:inline-block text-[9px] text-slate-900 bg-amber-300 px-1 py-0.2 rounded font-mono font-bold">Key Q</kbd>
                    </button>
                  </div>
                </div>

                {/* Clearance Honors: Green Apple (Break & Run) & Red Apple (One Visit Clearance) */}
                <div className="bg-slate-950/60 rounded-xl border border-white/5 p-2.5 sm:p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                    <span className="font-bold text-slate-200 flex items-center gap-1.5 text-xs sm:text-sm">
                      <span className="text-base">🍏</span> Clearance Honors (Apples)
                    </span>
                    <span className="text-[10px] text-slate-400">🍏 Break &amp; Run · 🍎 One Visit</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {/* GREEN APPLE — BREAK & RUN */}
                    <div className="flex items-center justify-between bg-emerald-950/50 border border-emerald-500/40 rounded-xl px-2.5 py-2 shadow-sm">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-2xl select-none leading-none filter drop-shadow shrink-0">🍏</span>
                        <div className="min-w-0">
                          <span className="text-xs font-black text-emerald-200 block leading-tight">Green Apple</span>
                          <span className="text-[10px] sm:text-[9px] text-emerald-400/90 font-semibold block leading-tight">Break &amp; Run</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => updateApple(1, 'green', -1)}
                          className="w-10 h-10 sm:w-8 sm:h-8 rounded-lg bg-emerald-900/70 hover:bg-emerald-800 active:scale-95 text-emerald-200 font-bold flex items-center justify-center border border-emerald-700/60 transition shadow"
                          title="Decrease Break & Run (Green Apple)"
                        >
                          <Minus className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                        </button>
                        <div className="min-w-8 text-center font-mono tabular-nums font-black text-lg text-white px-2 py-0.5 rounded-lg bg-slate-950 border border-emerald-500/50 shadow-inner">
                          {state.appleGreen1 || 0}
                        </div>
                        <button
                          type="button"
                          onClick={() => updateApple(1, 'green', 1)}
                          className="w-10 h-10 sm:w-8 sm:h-8 rounded-lg bg-gradient-to-r from-emerald-500 to-emerald-600 hover:brightness-110 active:scale-95 text-white font-bold flex items-center justify-center shadow transition"
                          title="Increase Break & Run (Green Apple)"
                        >
                          <Plus className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* RED APPLE — ONE VISIT CLEARANCE */}
                    <div className="flex items-center justify-between bg-red-950/50 border border-red-500/40 rounded-xl px-2.5 py-2 shadow-sm">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-2xl select-none leading-none filter drop-shadow shrink-0">🍎</span>
                        <div className="min-w-0">
                          <span className="text-xs font-black text-red-200 block leading-tight">Red Apple</span>
                          <span className="text-[10px] sm:text-[9px] text-red-400/90 font-semibold block leading-tight">
                            One Visit Clearance
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => updateApple(1, 'red', -1)}
                          className="w-10 h-10 sm:w-8 sm:h-8 rounded-lg bg-red-900/70 hover:bg-red-800 active:scale-95 text-red-200 font-bold flex items-center justify-center border border-red-700/60 transition shadow"
                          title="Decrease One Visit Clearance (Red Apple)"
                        >
                          <Minus className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                        </button>
                        <div className="min-w-8 text-center font-mono tabular-nums font-black text-lg text-white px-2 py-0.5 rounded-lg bg-slate-950 border border-red-500/50 shadow-inner">
                          {state.appleRed1 || 0}
                        </div>
                        <button
                          type="button"
                          onClick={() => updateApple(1, 'red', 1)}
                          className="w-10 h-10 sm:w-8 sm:h-8 rounded-lg bg-gradient-to-r from-red-500 to-red-600 hover:brightness-110 active:scale-95 text-white font-bold flex items-center justify-center shadow transition"
                          title="Increase One Visit Clearance (Red Apple)"
                        >
                          <Plus className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

              </div>

              {/* PLAYER 2 CARD */}
              <div
                className={`rounded-2xl p-3.5 sm:p-4 shadow-xl relative transition-all duration-200 border ${
                  (state.timeoutPlayer || 0) > 0
                    ? 'bg-gradient-to-b from-[#241712] via-[#131826] to-[#08101e] border-orange-400/80 ring-1 ring-orange-400/35'
                    : state.activeShooter === 2
                    ? 'bg-gradient-to-b from-[#172c54] via-[#0e1f3d] to-[#081224] border-amber-400 ring-2 ring-amber-400/50 shadow-[0_0_26px_rgba(251,191,36,0.2)]'
                    : state.activeShooter === 1
                    ? 'bg-slate-900/80 border-slate-800/80 opacity-85'
                    : 'bg-slate-900/95 border-slate-800'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <div className="flex items-center gap-2">
                    <span
                      className={`font-display text-xs uppercase font-extrabold tracking-wider ${
                        (state.timeoutPlayer || 0) > 0
                          ? 'text-orange-300'
                          : state.activeShooter === 2
                          ? 'text-amber-300'
                          : 'text-slate-400'
                      }`}
                    >
                      PLAYER 2
                    </span>
                    {state.activeShooter === 2 && !(state.timeoutPlayer && state.timeoutPlayer > 0) && (
                      <span
                        key={`on-table-p2-${state.activeShooter}`}
                        className="on-table-badge-pulse inline-flex items-center gap-1 bg-amber-400 text-slate-950 font-display text-[11px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded shadow-md"
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-red-600 animate-pulse" />
                        ON TABLE
                      </span>
                    )}
                    {(state.timeoutPlayer || 0) > 0 && (
                      <span className="inline-flex items-center gap-1 bg-orange-500 text-slate-950 font-display text-[11px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded shadow-md">
                        <Clock className="w-3 h-3" />
                        ON TIMEOUT · <span className="font-mono tabular-nums">{formatTimeoutDisplay()}</span>
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setTimeoutState(3)}
                      className={`min-h-[34px] sm:min-h-0 text-[11px] sm:text-[10px] px-2.5 py-1 sm:py-0.5 rounded-md font-bold transition flex items-center gap-1 active:scale-95 border whitespace-nowrap ${
                        (state.timeoutPlayer || 0) > 0
                          ? 'bg-orange-500/25 hover:bg-orange-500/35 text-orange-200 border-orange-400/70'
                          : 'bg-slate-800/90 hover:bg-orange-500/15 text-slate-300 hover:text-orange-200 border-slate-700 hover:border-orange-400/50'
                      }`}
                      title={(state.timeoutPlayer || 0) > 0 ? 'End Timeout for Both Players' : 'Take Timeout (Applies to Both Players)'}
                    >
                      <Clock className="w-3 h-3 sm:w-2.5 sm:h-2.5 text-orange-400" />
                      {(state.timeoutPlayer || 0) > 0 ? 'End Timeout' : 'Timeout'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveShooter(2)}
                      className={`min-h-[34px] sm:min-h-0 text-[11px] sm:text-[10px] px-2.5 py-1 sm:py-0.5 rounded-md font-bold transition flex items-center gap-1 active:scale-95 border whitespace-nowrap ${
                        state.activeShooter === 2
                          ? 'bg-amber-400/20 hover:bg-red-500/20 text-amber-200 hover:text-red-200 border-amber-400/60 hover:border-red-400/60'
                          : 'bg-slate-800/90 hover:bg-amber-500/15 text-slate-300 hover:text-amber-200 border-slate-700 hover:border-amber-400/50'
                      }`}
                      title={state.activeShooter === 2 ? 'Click to remove ON TABLE indicator (Hotkey 2 or 0)' : 'Mark Player 2 as active shooter ON TABLE (Hotkey 2)'}
                    >
                      {state.activeShooter === 2 ? (
                        <>
                          <X className="w-3 h-3 sm:w-2.5 sm:h-2.5" /> Clear On Table
                        </>
                      ) : (
                        <>
                          <Zap className="w-3 h-3 sm:w-2.5 sm:h-2.5 text-amber-400" /> Set On Table
                        </>
                      )}
                    </button>
                    <button
                      onClick={() => setTargetPlayerForFlag(2)}
                      className="min-h-[34px] sm:min-h-0 text-[11px] sm:text-[10px] text-slate-200 hover:text-white bg-slate-800/90 hover:bg-slate-700 px-2.5 sm:px-2 py-1 sm:py-0.5 rounded-md border border-slate-700 font-semibold transition flex items-center gap-1 whitespace-nowrap"
                    >
                      Change Flag <Globe className="w-3 h-3 sm:w-2.5 sm:h-2.5 text-slate-400" />
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2 mb-1.5">
                  <button
                    type="button"
                    onClick={() => setTargetPlayerForFlag(2)}
                    className="p-0.5 rounded-md hover:ring-2 hover:ring-slate-400 transition shrink-0"
                    title="Click to change flag"
                  >
                    <FlagBadge codeOrFlag={state.flag2} size="md" alt="P2 Flag" />
                  </button>
                  <input
                    ref={name2InputRef}
                    className={`flex-1 min-w-0 bg-slate-950/80 border border-slate-700/80 rounded-lg px-3 py-1.5 font-display text-xl sm:text-2xl tracking-wide text-white outline-none focus:border-amber-400 transition ${
                      state.nameBold2 === false && !/\*\*[^*]+\*\*/.test(state.name2 || '')
                        ? 'font-semibold'
                        : 'font-extrabold'
                    }`}
                    value={state.name2}
                    onChange={(e) => {
                      const prev = latestStateRef.current;
                      const updated = { ...prev, name2: e.target.value, updatedAt: getNextTs(prev.updatedAt) };
                      syncState(updated, false);
                    }}
                    onBlur={() => flushSync(false)}
                    placeholder="PLAYER 2 NAME"
                  />
                </div>

                {/* Name Boldness Controls (Whole Name or Selected/Word Part) */}
                <div className="flex flex-wrap items-center justify-between gap-1.5 mb-2.5 px-0.5">
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-1">
                    <span className="text-[10px] sm:text-[9px] uppercase font-bold text-slate-400 mr-0.5">Name:</span>
                    <button
                      type="button"
                      onClick={() => applyNameBoldMode(2, 'all')}
                      className={`min-h-[30px] sm:min-h-0 text-[11px] sm:text-[10px] px-2 sm:px-1.5 py-1 sm:py-0.5 rounded border font-bold transition ${
                        state.nameBold2 !== false && !/\*\*[^*]+\*\*/.test(state.name2 || '')
                          ? 'bg-slate-200 text-slate-950 border-slate-200'
                          : 'bg-slate-900/80 text-slate-300 border-slate-700 hover:text-white'
                      }`}
                      title="Make entire name bold"
                    >
                      All Bold
                    </button>
                    <button
                      type="button"
                      onClick={() => applyNameBoldMode(2, 'normal')}
                      className={`min-h-[30px] sm:min-h-0 text-[11px] sm:text-[10px] px-2 sm:px-1.5 py-1 sm:py-0.5 rounded border font-medium transition ${
                        state.nameBold2 === false && !/\*\*[^*]+\*\*/.test(state.name2 || '')
                          ? 'bg-slate-200 text-slate-950 border-slate-200 font-bold'
                          : 'bg-slate-900/80 text-slate-300 border-slate-700 hover:text-white'
                      }`}
                      title="Make entire name regular weight"
                    >
                      Normal
                    </button>
                    <button
                      type="button"
                      onClick={() => applyNameBoldMode(2, 'first')}
                      className="min-h-[30px] sm:min-h-0 text-[11px] sm:text-[10px] px-2 sm:px-1.5 py-1 sm:py-0.5 rounded border bg-slate-900/80 hover:bg-slate-800 text-slate-300 hover:text-white border-slate-700 font-semibold transition"
                      title="Bold only the 1st word"
                    >
                      1st Word
                    </button>
                    <button
                      type="button"
                      onClick={() => applyNameBoldMode(2, 'last')}
                      className="min-h-[30px] sm:min-h-0 text-[11px] sm:text-[10px] px-2 sm:px-1.5 py-1 sm:py-0.5 rounded border bg-slate-900/80 hover:bg-slate-800 text-slate-300 hover:text-white border-slate-700 font-semibold transition"
                      title="Bold only the last word"
                    >
                      Last Word
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => applyNameBoldMode(2, 'selection')}
                      className="min-h-[30px] sm:min-h-0 text-[11px] sm:text-[10px] px-2 sm:px-1.5 py-1 sm:py-0.5 rounded border bg-slate-900/80 hover:bg-slate-800 text-slate-200 border-slate-700 font-bold transition"
                      title="Highlight any part of the name above and click to toggle bold on just that part (or wrap with **text**)"
                    >
                      B Selected
                    </button>
                  </div>
                  {(/\*\*[^*]+\*\*/.test(state.name2 || '') || state.nameBold2 === false) && (
                    <span className="text-[10px] text-slate-400 uppercase tracking-wide truncate max-w-full">
                      Overlay: {renderFormattedNameJSX(state.name2 || 'PLAYER 2', state.nameBold2 !== false)}
                    </span>
                  )}
                </div>

                {/* Integrated Compact Horizontal Score Row */}
                <div className="bg-slate-950/60 rounded-xl border border-white/5 p-2 mb-2.5">
                  <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5 sm:gap-2">
                    {/* -1 Button */}
                    <button
                      onClick={() => updateScore(2, -1)}
                      className="h-14 sm:h-16 rounded-lg bg-slate-800/90 hover:bg-slate-700 text-slate-200 font-bold text-xs sm:text-sm flex flex-col items-center justify-center gap-0.5 transition active:scale-95 border border-slate-700 px-1.5"
                      title="Decrease Score (Hotkey L)"
                    >
                      <div className="flex items-center gap-1 whitespace-nowrap">
                        <Minus className="w-4 h-4 shrink-0" /> <span>−1 Frame</span>
                      </div>
                      <kbd className="hidden sm:inline-block text-[9px] text-slate-400 bg-slate-900/80 px-1 py-0.2 rounded font-mono">Key L</kbd>
                    </button>

                    {/* Score Number Display */}
                    <div className="px-3.5 sm:px-7 py-1.5 text-center bg-slate-900/90 rounded-lg border border-slate-700/60 shadow-inner min-w-[72px] sm:min-w-[94px]">
                      <div className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight text-white tabular-nums leading-none">
                        {state.score2}
                      </div>
                      <div className="text-[9px] uppercase tracking-wider text-slate-400 font-bold mt-1">Frames</div>
                    </div>

                    {/* +1 Button */}
                    <button
                      onClick={() => updateScore(2, 1)}
                      className="h-14 sm:h-16 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 hover:brightness-110 text-slate-950 font-black text-xs sm:text-sm flex flex-col items-center justify-center gap-0.5 shadow-md shadow-amber-500/20 transition active:scale-95 px-1.5"
                      title="Increase Score (Hotkey P)"
                    >
                      <div className="flex items-center gap-1 whitespace-nowrap">
                        <Plus className="w-4 h-4 shrink-0" /> <span>+1 Frame</span>
                      </div>
                      <kbd className="hidden sm:inline-block text-[9px] text-slate-900 bg-amber-300 px-1 py-0.2 rounded font-mono font-bold">Key P</kbd>
                    </button>
                  </div>
                </div>

                {/* Clearance Honors: Green Apple (Break & Run) & Red Apple (One Visit Clearance) */}
                <div className="bg-slate-950/60 rounded-xl border border-white/5 p-2.5 sm:p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                    <span className="font-bold text-slate-200 flex items-center gap-1.5 text-xs sm:text-sm">
                      <span className="text-base">🍏</span> Clearance Honors (Apples)
                    </span>
                    <span className="text-[10px] text-slate-400">🍏 Break &amp; Run · 🍎 One Visit</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {/* GREEN APPLE — BREAK & RUN */}
                    <div className="flex items-center justify-between bg-emerald-950/50 border border-emerald-500/40 rounded-xl px-2.5 py-2 shadow-sm">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-2xl select-none leading-none filter drop-shadow shrink-0">🍏</span>
                        <div className="min-w-0">
                          <span className="text-xs font-black text-emerald-200 block leading-tight">Green Apple</span>
                          <span className="text-[10px] sm:text-[9px] text-emerald-400/90 font-semibold block leading-tight">Break &amp; Run</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => updateApple(2, 'green', -1)}
                          className="w-10 h-10 sm:w-8 sm:h-8 rounded-lg bg-emerald-900/70 hover:bg-emerald-800 active:scale-95 text-emerald-200 font-bold flex items-center justify-center border border-emerald-700/60 transition shadow"
                          title="Decrease Break & Run (Green Apple)"
                        >
                          <Minus className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                        </button>
                        <div className="min-w-8 text-center font-mono tabular-nums font-black text-lg text-white px-2 py-0.5 rounded-lg bg-slate-950 border border-emerald-500/50 shadow-inner">
                          {state.appleGreen2 || 0}
                        </div>
                        <button
                          type="button"
                          onClick={() => updateApple(2, 'green', 1)}
                          className="w-10 h-10 sm:w-8 sm:h-8 rounded-lg bg-gradient-to-r from-emerald-500 to-emerald-600 hover:brightness-110 active:scale-95 text-white font-bold flex items-center justify-center shadow transition"
                          title="Increase Break & Run (Green Apple)"
                        >
                          <Plus className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* RED APPLE — ONE VISIT CLEARANCE */}
                    <div className="flex items-center justify-between bg-red-950/50 border border-red-500/40 rounded-xl px-2.5 py-2 shadow-sm">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-2xl select-none leading-none filter drop-shadow shrink-0">🍎</span>
                        <div className="min-w-0">
                          <span className="text-xs font-black text-red-200 block leading-tight">Red Apple</span>
                          <span className="text-[10px] sm:text-[9px] text-red-400/90 font-semibold block leading-tight">
                            One Visit Clearance
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => updateApple(2, 'red', -1)}
                          className="w-10 h-10 sm:w-8 sm:h-8 rounded-lg bg-red-900/70 hover:bg-red-800 active:scale-95 text-red-200 font-bold flex items-center justify-center border border-red-700/60 transition shadow"
                          title="Decrease One Visit Clearance (Red Apple)"
                        >
                          <Minus className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                        </button>
                        <div className="min-w-8 text-center font-mono tabular-nums font-black text-lg text-white px-2 py-0.5 rounded-lg bg-slate-950 border border-red-500/50 shadow-inner">
                          {state.appleRed2 || 0}
                        </div>
                        <button
                          type="button"
                          onClick={() => updateApple(2, 'red', 1)}
                          className="w-10 h-10 sm:w-8 sm:h-8 rounded-lg bg-gradient-to-r from-red-500 to-red-600 hover:brightness-110 active:scale-95 text-white font-bold flex items-center justify-center shadow transition"
                          title="Increase One Visit Clearance (Red Apple)"
                        >
                          <Plus className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

              </div>
            </div>

            {/* Quick Actions Row */}
            <div className="flex flex-wrap items-center justify-center gap-2 py-0.5">
              {/* Active Shooter (On Table) Segmented Control with instant Off/Remove option */}
              <div className="inline-flex items-center bg-slate-900 border border-slate-700/80 rounded-lg p-0.5 gap-0.5 shadow-sm max-w-full">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 px-2 flex items-center gap-1 whitespace-nowrap">
                  <Zap className="w-3 h-3 text-amber-400" /> On Table:
                </span>
                <button
                  type="button"
                  onClick={() => setActiveShooter(1)}
                  className={`min-h-[36px] sm:min-h-0 px-3 sm:px-2.5 py-1 rounded-md text-xs font-black transition flex items-center gap-1 whitespace-nowrap ${
                    state.activeShooter === 1
                      ? 'bg-amber-400 text-slate-950 shadow'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                  title="Mark Player 1 On Table (Hotkey 1)"
                >
                  P1 <kbd className="hidden sm:inline text-[9px] opacity-70 font-mono">1</kbd>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveShooter(0)}
                  className={`min-h-[36px] sm:min-h-0 px-3 sm:px-2.5 py-1 rounded-md text-xs font-bold transition flex items-center gap-1 whitespace-nowrap ${
                    (state.activeShooter || 0) === 0
                      ? 'bg-slate-700 text-white shadow'
                      : 'text-slate-400 hover:bg-slate-800 hover:text-red-300'
                  }`}
                  title="Remove On Table indicator when not tracking turns (Hotkey 0)"
                >
                  Off <kbd className="hidden sm:inline text-[9px] opacity-70 font-mono">0</kbd>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveShooter(2)}
                  className={`min-h-[36px] sm:min-h-0 px-3 sm:px-2.5 py-1 rounded-md text-xs font-black transition flex items-center gap-1 whitespace-nowrap ${
                    state.activeShooter === 2
                      ? 'bg-amber-400 text-slate-950 shadow'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                  title="Mark Player 2 On Table (Hotkey 2)"
                >
                  P2 <kbd className="hidden sm:inline text-[9px] opacity-70 font-mono">2</kbd>
                </button>
              </div>

              {/* Timeout Segmented Control with Duration Preset (Applies to Both Players) */}
              <div className="inline-flex flex-wrap items-center bg-slate-900 border border-slate-700/80 rounded-lg p-0.5 gap-0.5 shadow-sm max-w-full">
                <span className="text-[10px] font-black uppercase tracking-wider text-orange-300 px-2 flex items-center gap-1 whitespace-nowrap">
                  <Clock className="w-3 h-3 text-orange-400" /> Timeout:
                </span>
                <button
                  type="button"
                  onClick={() => setTimeoutState(3)}
                  className={`min-h-[36px] sm:min-h-0 px-3 py-1 rounded-md text-xs font-black transition flex items-center gap-1 whitespace-nowrap ${
                    (state.timeoutPlayer || 0) > 0
                      ? 'bg-orange-400 text-slate-950 shadow'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                  title="Put both players on timeout (Hotkey T)"
                >
                  On <kbd className="hidden sm:inline text-[9px] opacity-70 font-mono">T</kbd>
                </button>
                <button
                  type="button"
                  onClick={() => setTimeoutState(0)}
                  className={`min-h-[36px] sm:min-h-0 px-2.5 py-1 rounded-md text-xs font-bold transition whitespace-nowrap ${
                    (state.timeoutPlayer || 0) === 0
                      ? 'bg-slate-700 text-white shadow'
                      : 'text-slate-400 hover:bg-slate-800 hover:text-orange-200'
                  }`}
                  title="End timeout and resume match"
                >
                  Off
                </button>
                <select
                  aria-label="Timeout Duration"
                  value={state.timeoutDurationSec !== undefined ? state.timeoutDurationSec : 300}
                  onChange={(e) => updateTimeoutDuration(parseInt(e.target.value, 10) || 0)}
                  className="min-h-[34px] sm:min-h-0 bg-slate-950 border border-slate-700/80 rounded-md px-2 py-1 text-[11px] font-bold text-orange-200 outline-none focus:border-orange-400 cursor-pointer ml-0.5"
                >
                  <option value={60}>1 min</option>
                  <option value={180}>3 min</option>
                  <option value={300}>5 min</option>
                  <option value={600}>10 min</option>
                  <option value={0}>Untimed</option>
                </select>
              </div>

              <button
                type="button"
                onClick={() => setShowMatchReportModal(true)}
                className={`min-h-[38px] sm:min-h-0 px-3.5 py-1.5 rounded-lg font-bold text-xs flex items-center gap-1.5 border transition active:scale-95 shadow-sm ${
                  isMatchConcluded
                    ? 'bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 border-amber-300 font-black shadow-amber-500/30 animate-pulse'
                    : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
                }`}
                title="View Post-Match Summary Report & Performance Statistics"
              >
                <BarChart2 className="w-3.5 h-3.5" /> Post-Match Report {isMatchConcluded && '🏆'}
              </button>
              <button
                onClick={swapPlayers}
                className="min-h-[38px] sm:min-h-0 px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs flex items-center gap-1.5 border border-slate-700 transition active:scale-95"
              >
                <ArrowLeftRight className="w-3.5 h-3.5 text-slate-400" /> Swap Players &amp; Flags <kbd className="hidden sm:inline text-[9px] text-slate-400 bg-slate-900 px-1 py-0.2 rounded font-mono">S</kbd>
              </button>
              <button
                onClick={resetScores}
                className="min-h-[38px] sm:min-h-0 px-3.5 py-1.5 rounded-lg bg-red-950/70 hover:bg-red-900 border border-red-800/80 text-red-300 font-bold text-xs flex items-center gap-1.5 transition active:scale-95"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Reset Scores &amp; Break/Run <kbd className="hidden sm:inline text-[9px] text-red-300 bg-red-950 px-1 py-0.2 rounded font-mono">R</kbd>
              </button>
            </div>

            {/* Match Information Form (Centralized Bottom Panel with Larger Font) */}
            <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-4 sm:p-5 space-y-3.5">
              <div className="flex flex-col sm:flex-row items-center justify-between gap-2 border-b border-slate-800 pb-2.5 text-center sm:text-left">
                <div>
                  <h3 className="font-display text-base sm:text-lg uppercase tracking-wider text-white font-extrabold">
                    Match Details &amp; Broadcast Settings
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">Real-time persistent sync to OBS broadcast overlay</p>
                </div>
                <span className="text-xs font-semibold text-emerald-400/90">
                  Autosaved
                </span>
              </div>

              {/* Centralized Form Fields with Enhanced Font Size & Mobile Ergonomics */}
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 sm:gap-4">
                <div>
                  <label className="text-xs uppercase font-bold text-slate-300 block mb-1">Venue / City</label>
                  <input
                    className="w-full min-h-[44px] sm:min-h-0 bg-slate-950 border border-slate-700/80 rounded-lg px-3 py-2 text-white text-base sm:text-sm font-medium outline-none focus:border-amber-400 transition"
                    value={state.venue}
                    onChange={(e) => {
                      const prev = latestStateRef.current;
                      const updated = { ...prev, venue: e.target.value, updatedAt: getNextTs(prev.updatedAt) };
                      syncState(updated, false);
                    }}
                    onBlur={() => flushSync(false)}
                    placeholder="e.g. HARARE, ZIMBABWE"
                  />
                </div>

                <div>
                  <label className="text-xs uppercase font-bold text-slate-300 block mb-1">Match Type</label>
                  <input
                    className="w-full min-h-[44px] sm:min-h-0 bg-slate-950 border border-slate-700/80 rounded-lg px-3 py-2 text-white text-base sm:text-sm font-medium outline-none focus:border-amber-400 transition"
                    value={state.matchType || state.tournament || ''}
                    onChange={(e) => {
                      const prev = latestStateRef.current;
                      const updated = {
                        ...prev,
                        matchType: e.target.value,
                        tournament: e.target.value,
                        updatedAt: getNextTs(prev.updatedAt)
                      };
                      syncState(updated, false);
                    }}
                    onBlur={() => flushSync(false)}
                    placeholder="e.g. Challenge Match, Money Match, Tournament"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="text-xs uppercase font-bold text-slate-300">Prize Pot</label>
                    <button
                      type="button"
                      onClick={() => {
                        const latest = latestStateRef.current;
                        const nextShowPot = latest.showPot === false;
                        const updated: ScoreState = { ...latest, showPot: nextShowPot, updatedAt: getNextTs(latest.updatedAt) };
                        syncState(updated, true);
                        showToast(nextShowPot ? 'Prize Pot shown on overlay' : 'Prize Pot removed for tournament');
                      }}
                      title={state.showPot === false ? 'Show Prize Pot on overlay' : 'Remove Prize Pot altogether for tournaments'}
                      className={`px-2.5 py-1 sm:px-2 sm:py-0.5 rounded text-[10px] font-bold uppercase tracking-wide border transition cursor-pointer whitespace-nowrap shrink-0 ${
                        state.showPot === false
                          ? 'bg-slate-200 text-slate-950 border-slate-200 hover:bg-white'
                          : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-red-950/60 hover:text-red-300 hover:border-red-700/50'
                      }`}
                    >
                      {state.showPot === false ? 'Show Pot' : 'Remove Pot'}
                    </button>
                  </div>
                  {state.showPot === false ? (
                    <div className="w-full min-h-[44px] sm:min-h-0 bg-slate-950/60 border border-dashed border-slate-700/80 rounded-lg px-3 py-2 text-slate-400 text-xs font-semibold flex items-center justify-between">
                      <span>Pot hidden (Tournament mode)</span>
                    </div>
                  ) : (
                    <input
                      className="w-full min-h-[44px] sm:min-h-0 bg-slate-950 border border-slate-700/80 rounded-lg px-3 py-2 text-white text-base sm:text-sm font-medium outline-none focus:border-amber-400 transition"
                      value={state.pot}
                      onChange={(e) => {
                        const prev = latestStateRef.current;
                        const updated = { ...prev, pot: e.target.value, updatedAt: getNextTs(prev.updatedAt) };
                        syncState(updated, false);
                      }}
                      onBlur={() => flushSync(false)}
                      placeholder="e.g. $500 (empty hides POT)"
                    />
                  )}
                </div>

                <div>
                  <label className="text-xs uppercase font-bold text-slate-300 block mb-1">
                    {matchFormat === 'bestOf'
                      ? 'Best Of (Frames)'
                      : matchFormat === 'frames'
                        ? 'Frames To Play'
                        : 'Race To (Frames)'}
                  </label>
                  <div className="flex gap-2">
                    <select
                      aria-label="Match format"
                      className="min-w-0 flex-1 min-h-[44px] sm:min-h-0 bg-slate-950 border border-slate-700/80 rounded-lg px-2.5 py-2 text-white text-sm sm:text-xs font-semibold outline-none focus:border-amber-400 cursor-pointer transition"
                      value={matchFormat}
                      onChange={(e) => {
                        const prev = latestStateRef.current;
                        const nextFormat = (e.target.value === 'bestOf' || e.target.value === 'frames') ? e.target.value : 'race';
                        const updated: ScoreState = { ...prev, matchFormat: nextFormat, updatedAt: getNextTs(prev.updatedAt) };
                        syncState(updated, true);
                        const label = nextFormat === 'bestOf' ? 'Best of' : nextFormat === 'frames' ? 'Frames to play' : 'Race to';
                        showToast(`Match format: ${label} ${prev.raceTo || 5}`);
                      }}
                    >
                      <option value="race">Race to</option>
                      <option value="bestOf">Best of</option>
                      <option value="frames">Frames to play</option>
                    </select>
                    <input
                      type="number"
                      min="1"
                      max="999"
                      className="w-20 shrink-0 min-h-[44px] sm:min-h-0 bg-slate-950 border border-slate-700/80 rounded-lg px-2.5 py-2 text-white font-mono tabular-nums font-bold text-base sm:text-sm outline-none focus:border-amber-400 transition"
                      value={state.raceTo}
                      onChange={(e) => {
                        const prev = latestStateRef.current;
                        const val = Math.max(1, Math.min(999, parseInt(e.target.value, 10) || 1));
                        const updated = { ...prev, raceTo: val, updatedAt: getNextTs(prev.updatedAt) };
                        syncState(updated, false);
                      }}
                      onBlur={() => flushSync(false)}
                    />
                  </div>
                  <p className="text-[10px] text-slate-400 mt-1">
                    {matchFormat === 'bestOf'
                      ? `First to ${winThreshold} frame${winThreshold === 1 ? '' : 's'} wins`
                      : matchFormat === 'frames'
                        ? `Ends after ${raceTarget} total frame${raceTarget === 1 ? '' : 's'} (draw possible)`
                        : `First to ${raceTarget} frame${raceTarget === 1 ? '' : 's'} wins`}
                  </p>
                </div>

                <div>
                  <label className="text-xs uppercase font-bold text-slate-300 block mb-1">Brand / Media</label>
                  <input
                    className="w-full min-h-[44px] sm:min-h-0 bg-slate-950 border border-slate-700/80 rounded-lg px-3 py-2 text-white text-base sm:text-sm font-medium outline-none focus:border-amber-400 transition"
                    value={state.brand}
                    onChange={(e) => {
                      const prev = latestStateRef.current;
                      const updated = { ...prev, brand: e.target.value, updatedAt: getNextTs(prev.updatedAt) };
                      syncState(updated, false);
                    }}
                    onBlur={() => flushSync(false)}
                    placeholder="e.g. KRAVO PLATNUMZ OFFICIAL"
                  />
                </div>

                <div>
                  <label className="text-xs uppercase font-bold text-slate-300 block mb-1">Overlay Position</label>
                  <select
                    className="w-full min-h-[44px] sm:min-h-0 bg-slate-950 border border-slate-700/80 rounded-lg px-3 py-2 text-white text-base sm:text-sm font-medium outline-none focus:border-amber-400 cursor-pointer transition"
                    value={state.overlayPosition || 'bottom'}
                    onChange={(e) => {
                      const prev = latestStateRef.current;
                      const pos = (e.target.value === 'top' ? 'top' : 'bottom') as 'bottom' | 'top';
                      const updated = { ...prev, overlayPosition: pos, updatedAt: getNextTs(prev.updatedAt) };
                      syncState(updated, true);
                    }}
                  >
                    <option value="bottom">Bottom (Standard Broadcast)</option>
                    <option value="top">Top (Header Banner)</option>
                  </select>
                </div>
              </div>

              {/* Optional Tournament Stage Control */}
              <div className="rounded-xl bg-slate-950/60 border border-slate-800/90 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <label className="text-xs uppercase font-bold text-slate-300">
                      Tournament Stage
                    </label>
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded border border-slate-700/80 bg-slate-900 text-slate-400">
                      Optional
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const latest = latestStateRef.current;
                      const nextShowStage = !Boolean(latest.showStage);
                      const nextStage = nextShowStage && !(latest.stage || '').trim()
                        ? 'QUARTER FINAL'
                        : (latest.stage || '');
                      const updated: ScoreState = {
                        ...latest,
                        showStage: nextShowStage,
                        stage: nextStage,
                        updatedAt: getNextTs(latest.updatedAt)
                      };
                      syncState(updated, true);
                      showToast(nextShowStage ? `Tournament stage shown: ${nextStage}` : 'Tournament stage hidden on overlay');
                    }}
                    title={state.showStage ? 'Hide tournament stage from overlay' : 'Show tournament stage on bottom bar of overlay'}
                    className={`px-2.5 py-1 sm:px-2.5 sm:py-0.5 rounded text-[10px] font-bold uppercase tracking-wide border transition cursor-pointer whitespace-nowrap shrink-0 ${
                      state.showStage
                        ? 'bg-slate-800 text-slate-200 border-slate-700 hover:bg-red-950/60 hover:text-red-300 hover:border-red-700/50'
                        : 'bg-amber-400 text-slate-950 border-amber-300 hover:bg-amber-300 font-black'
                    }`}
                  >
                    {state.showStage ? 'Hide Stage' : 'Show Stage'}
                  </button>
                </div>

                {!state.showStage ? (
                  <div className="w-full min-h-[42px] sm:min-h-[36px] bg-slate-950/70 border border-dashed border-slate-700/80 rounded-lg px-3 py-2 text-slate-400 text-xs font-medium flex items-center justify-between gap-2">
                    <span>
                      {(state.stage || '').trim()
                        ? `Stage hidden (${(state.stage || '').trim()}) — click Show Stage to display on overlay`
                        : 'Tournament stage hidden on overlay — optional for knockout / round-robin events'}
                    </span>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <input
                      className="w-full min-h-[44px] sm:min-h-0 bg-slate-950 border border-slate-700/80 rounded-lg px-3 py-2 text-white text-base sm:text-sm font-medium uppercase outline-none focus:border-amber-400 transition"
                      value={state.stage || ''}
                      maxLength={60}
                      onChange={(e) => {
                        const prev = latestStateRef.current;
                        const updated: ScoreState = {
                          ...prev,
                          stage: e.target.value,
                          updatedAt: getNextTs(prev.updatedAt)
                        };
                        syncState(updated, false);
                      }}
                      onBlur={() => flushSync(false)}
                      placeholder="e.g. QUARTER FINAL, SEMI FINAL, FINAL, LAST 16"
                    />
                    <div className="flex flex-wrap items-center gap-1.5">
                      {['GROUP STAGE', 'LAST 32', 'LAST 16', 'QUARTER FINAL', 'SEMI FINAL', 'FINAL'].map((presetStage) => {
                        const isActive = (state.stage || '').trim().toUpperCase() === presetStage;
                        return (
                          <button
                            key={presetStage}
                            type="button"
                            onClick={() => {
                              const prev = latestStateRef.current;
                              const updated: ScoreState = {
                                ...prev,
                                stage: presetStage,
                                showStage: true,
                                updatedAt: getNextTs(prev.updatedAt)
                              };
                              syncState(updated, true);
                              showToast(`Stage set to ${presetStage}`);
                            }}
                            className={`px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wide border transition cursor-pointer ${
                              isActive
                                ? 'bg-amber-400 text-slate-950 border-amber-300 shadow-sm font-black'
                                : 'bg-slate-900 text-slate-300 border-slate-700/80 hover:bg-slate-800 hover:text-white'
                            }`}
                          >
                            {presetStage}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Overlay Theme Presets & Winner Banner Display */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4 pt-1">
                <div>
                  <label className="text-xs uppercase font-bold text-slate-300 block mb-1.5">
                    Overlay Theme Preset
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {(
                      [
                        { id: 'royal', label: 'Royal Blue', swatch: '#0e47a1' },
                        { id: 'carbon', label: 'Carbon', swatch: '#1e293b' },
                        { id: 'emerald', label: 'Emerald', swatch: '#047857' },
                        { id: 'crimson', label: 'Crimson', swatch: '#b91c1c' }
                      ] as const
                    ).map((preset) => {
                      const activeTheme = state.overlayTheme || 'royal';
                      const isActive = activeTheme === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => {
                            const prev = latestStateRef.current;
                            const updated: ScoreState = {
                              ...prev,
                              overlayTheme: preset.id,
                              updatedAt: getNextTs(prev.updatedAt)
                            };
                            syncState(updated, true);
                            showToast(`Overlay theme: ${preset.label}`);
                          }}
                          className={`min-h-[40px] sm:min-h-0 px-2.5 py-2 rounded-lg border text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap transition cursor-pointer ${
                            isActive
                              ? 'bg-slate-800 text-white border-amber-400 shadow-sm ring-1 ring-amber-400/40'
                              : 'bg-slate-950 text-slate-300 border-slate-700/80 hover:bg-slate-900 hover:text-white'
                          }`}
                        >
                          <span
                            className="w-3 h-3 rounded-sm border border-white/25 shrink-0"
                            style={{ backgroundColor: preset.swatch }}
                            aria-hidden="true"
                          />
                          <span>{preset.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="text-xs uppercase font-bold text-slate-300 block mb-1.5">
                    OBS Winner Banner
                  </label>
                  <div className="grid grid-cols-3 gap-1 bg-slate-950 border border-slate-700/80 rounded-lg p-1">
                    {(
                      [
                        { id: 'popup', label: 'Full Popup' },
                        { id: 'compact', label: 'Compact Strip' },
                        { id: 'off', label: 'Hidden' }
                      ] as const
                    ).map((opt) => {
                      const activeStyle = state.winnerBannerStyle || 'popup';
                      const isActive = activeStyle === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            const prev = latestStateRef.current;
                            const updated: ScoreState = {
                              ...prev,
                              winnerBannerStyle: opt.id,
                              updatedAt: getNextTs(prev.updatedAt)
                            };
                            syncState(updated, true);
                            showToast(`Winner banner: ${opt.label}`);
                          }}
                          className={`min-h-[38px] sm:min-h-0 px-2 py-1.5 rounded-md text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                            isActive
                              ? 'bg-amber-400 text-slate-950 font-black shadow'
                              : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Sync Mode & Reset Footer */}
              <div className="pt-2.5 border-t border-slate-800/80 flex flex-col sm:flex-row items-center justify-between text-center gap-2.5">
                <span className="text-xs text-slate-400">
                  Entered details stay saved even when refreshing the browser or restarting the computer.
                </span>
                <div className="flex flex-wrap items-center justify-center sm:justify-end gap-2">
                  <label className="flex items-center gap-1.5 text-xs text-slate-300 font-semibold">
                    <span>Sync Mode:</span>
                    <select
                      className="min-h-[38px] sm:min-h-0 bg-slate-950 border border-slate-700/80 rounded-lg px-2.5 py-1.5 text-white text-xs font-semibold outline-none focus:border-amber-400 cursor-pointer transition"
                      value={syncMode}
                      onChange={(e) => {
                        const mode = (e.target.value === 'local' || e.target.value === 'cloud' ? e.target.value : 'auto') as SyncMode;
                        setSyncMode(mode);
                        try {
                          localStorage.setItem('platnumz-sync-mode', mode);
                        } catch (err) {}
                        if (syncEngineRef.current) {
                          syncEngineRef.current.setSyncMode(mode);
                          syncEngineRef.current.reconnectNow();
                        }
                        const labels: Record<SyncMode, string> = {
                          auto: 'Auto Hybrid (Recommended)',
                          local: 'Local / OBS Direct',
                          cloud: 'Cloud Multi-Device (0ms)'
                        };
                        showToast(`Sync Mode: ${labels[mode]}`);
                      }}
                    >
                      <option value="auto">Auto Hybrid (Best · Recommended)</option>
                      <option value="local">Local / OBS Direct (Same PC & Wi-Fi)</option>
                      <option value="cloud">Cloud Multi-Device (0ms Mobile ↔ OBS)</option>
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={resetToDefaults}
                    className="min-h-[38px] sm:min-h-0 px-3 py-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-300 hover:text-white text-xs font-semibold border border-slate-700 transition"
                    title="Restore clean match template (PLAYER 1 vs PLAYER 2, 0 - 0, Race to 5)"
                  >
                    Restore Sample Defaults
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: LIVE OBS PREVIEW */}
        {activeTab === 'preview' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-900 border border-slate-800 p-4 rounded-2xl">
              <div>
                <h3 className="text-sm font-black text-white flex items-center gap-2">
                  <Tv className="w-4 h-4 text-amber-400" /> Live Broadcast Simulator
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Real-time OBS &amp; Streamlabs Mobile stream overlay — auto-scales cleanly across mobile widgets, tablets, and 1080p screens.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => {
                    setPreviewLoaded(false);
                    setPreviewReloadKey((k) => k + 1);
                  }}
                  className="flex-1 sm:flex-initial justify-center min-h-[40px] sm:min-h-0 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5 border border-slate-700 transition"
                  title="Reload live OBS overlay preview"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${!previewLoaded ? 'animate-spin text-amber-400' : ''}`} /> Refresh
                </button>
                <button
                  onClick={() => downloadFile('overlay.html')}
                  className="flex-1 sm:flex-initial justify-center min-h-[40px] sm:min-h-0 px-3.5 py-1.5 rounded-lg bg-amber-400 text-slate-950 text-xs font-black flex items-center gap-1.5 shadow"
                  title="Download standalone overlay.html pre-linked to your channel for OBS Studio Local File mode"
                >
                  <Download className="w-3.5 h-3.5" /> Download OBS File
                </button>
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(overlayUrl);
                    showToast('Copied OBS URL!');
                  }}
                  className="flex-1 sm:flex-initial justify-center min-h-[40px] sm:min-h-0 px-3.5 py-1.5 rounded-lg bg-slate-800 text-slate-200 text-xs font-bold flex items-center gap-1.5 border border-slate-700"
                >
                  <Copy className="w-3.5 h-3.5" /> Copy OBS URL
                </button>
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(streamlabsOverlayUrl);
                    showToast('Copied Streamlabs Mobile Custom URL!');
                  }}
                  className="flex-1 sm:flex-initial justify-center min-h-[40px] sm:min-h-0 px-3.5 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 text-xs font-bold flex items-center gap-1.5 border border-emerald-500/40 transition"
                  title="Copy Streamlabs Mobile Custom URL (auto-scales inside mobile widget boxes)"
                >
                  <Copy className="w-3.5 h-3.5 text-emerald-400" /> Copy Streamlabs URL
                </button>
                <a
                  href={overlayUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex-1 sm:flex-initial justify-center min-h-[40px] sm:min-h-0 px-3.5 py-1.5 rounded-lg bg-slate-800 text-slate-200 text-xs font-bold flex items-center gap-1.5 border border-slate-700"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> Open Direct Overlay
                </a>
              </div>
            </div>

            {isDevPreviewOrigin && (
              <div className="bg-amber-500/10 border border-amber-400/40 rounded-xl px-4 py-3 text-xs text-amber-200 leading-relaxed">
                <strong className="text-amber-300">OBS Studio &amp; Streamlabs Mobile Note:</strong> The <span className="font-mono">ais-dev</span> preview URL is private to this workspace. For OBS Local File click <strong className="text-white">Download OBS File</strong>; for <strong className="text-emerald-300">Streamlabs Mobile</strong> (Editor &rarr; Add Layer &rarr; Custom URL), copy the Streamlabs URL from the public/shared app URL.
              </div>
            )}

            {/* Responsive Broadcast Simulator Frame */}
            <div className="relative rounded-2xl overflow-hidden border-2 border-slate-800 shadow-2xl bg-[#030914] bg-[radial-gradient(circle_at_50%_35%,rgba(14,56,130,0.38)_0%,rgba(3,9,20,0.96)_75%)] h-[320px] sm:h-auto sm:aspect-video w-full">
              {!previewLoaded && (
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-0">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-400">
                    <RefreshCw className="w-4 h-4 animate-spin text-amber-400" />
                    <span>Loading OBS Overlay Simulator…</span>
                  </div>
                </div>
              )}
              <iframe
                key={`${previewReloadKey}-${accountSlug || state.room || 'platnumz-live-match'}`}
                src={`/overlay.html?room=${encodeURIComponent(accountSlug || state.room || 'platnumz-live-match')}`}
                title="OBS Overlay Preview"
                onLoad={() => setPreviewLoaded(true)}
                className="relative z-10 block w-full h-full sm:absolute sm:inset-0 border-none bg-transparent"
              />
            </div>
          </div>
        )}

        {/* TAB: CHANNEL & BRANDING (Zero Login Required) */}
        {activeTab === 'account' && (
          <div className="max-w-3xl mx-auto space-y-5">
            <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-6 shadow-2xl">
              {/* Header Summary */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-5">
                <div className="flex items-center gap-3.5">
                  <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-400 to-amber-500 text-slate-950 font-black text-xl flex items-center justify-center shadow-lg shrink-0">
                    {(accountInfo?.displayName || state.brand || 'P').charAt(0).toUpperCase()}
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base sm:text-lg font-black text-white">
                        {accountInfo ? accountInfo.displayName : 'Channel & Broadcast Branding'}
                      </h3>
                      {accountSlug ? (
                        <span className="text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 px-2 py-0.5 rounded-full font-bold">
                          Dedicated Portal
                        </span>
                      ) : (
                        <span className="text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/40 px-2 py-0.5 rounded-full font-bold">
                          Main Controller
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400 font-mono mt-0.5">
                      {accountSlug ? `/u/${accountSlug}` : `Room: ${state.room || 'platnumz-live-match'}`}
                    </p>
                  </div>
                </div>

                {accountSlug ? (
                  <button
                    type="button"
                    onClick={() => {
                      lockAccount();
                      showToast('Portal locked');
                    }}
                    className="self-start sm:self-auto px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold transition flex items-center gap-1.5"
                  >
                    <Lock className="w-3.5 h-3.5" /> Lock Controller
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setActiveTab('admin')}
                    className="self-start sm:self-auto px-3.5 py-1.5 rounded-xl bg-rose-600/25 hover:bg-rose-600/40 border border-rose-500/40 text-rose-200 text-xs font-bold transition flex items-center gap-1.5"
                  >
                    <Shield className="w-3.5 h-3.5 text-rose-400" /> Admin Hub
                  </button>
                )}
              </div>

              {/* Dedicated Controller Link (when on /u/<slug>) */}
              {accountSlug && (
                <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black uppercase text-slate-200 tracking-wider flex items-center gap-2">
                      <Link2 className="w-4 h-4 text-emerald-400" /> Dedicated Controller URL
                    </span>
                    <span className="text-[10px] text-slate-400 font-mono">Passcode Protected</span>
                  </div>
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <div className="flex-1 bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 font-mono text-xs text-emerald-300 truncate select-all">
                      {typeof window !== 'undefined' ? `${window.location.origin}/u/${accountSlug}` : `/u/${accountSlug}`}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const url = `${window.location.origin}/u/${accountSlug}`;
                        navigator.clipboard.writeText(url);
                        showToast('Copied Controller URL!');
                      }}
                      className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs transition flex items-center justify-center gap-1.5 shrink-0"
                    >
                      <Copy className="w-3.5 h-3.5" /> Copy Portal URL
                    </button>
                  </div>
                </div>
              )}

              {/* OBS & Streamlabs Mobile Browser Source Card */}
              <div className="bg-gradient-to-br from-[#0c2044] to-slate-950 border border-blue-500/40 rounded-xl p-4 sm:p-5 space-y-3 shadow-lg">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Key className="w-4 h-4 text-amber-400" />
                    <span className="text-xs font-black uppercase text-amber-300 tracking-wider">OBS Studio &amp; Streamlabs Mobile URL</span>
                  </div>
                  <span className="text-[10px] bg-blue-500/20 text-blue-300 border border-blue-400/30 px-2 py-0.5 rounded-full font-mono">
                    Isolated Channel
                  </span>
                </div>

                <p className="text-xs text-slate-300 leading-relaxed">
                  Paste into OBS Studio (<strong className="text-white">Browser Source</strong>) or Streamlabs Mobile (<strong className="text-emerald-300">Editor &rarr; Add Layer &rarr; Custom URL</strong>). Only scores saved on channel{' '}
                  <span className="font-mono text-amber-300">{accountSlug || state.room || 'platnumz-live-match'}</span> appear on this overlay:
                </p>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <div className="flex-1 bg-slate-950/90 border border-slate-700/80 rounded-xl px-3 py-2 font-mono text-xs text-amber-300 truncate select-all">
                    {overlayUrl}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(overlayUrl);
                      showToast('Copied OBS URL!');
                    }}
                    className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs shadow-md transition flex items-center justify-center gap-1.5 shrink-0 active:scale-95"
                  >
                    <Copy className="w-3.5 h-3.5" /> Copy OBS Link
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(streamlabsOverlayUrl);
                      showToast('Copied Streamlabs Mobile Custom URL!');
                    }}
                    className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs shadow-md transition flex items-center justify-center gap-1.5 shrink-0 active:scale-95"
                  >
                    <Copy className="w-3.5 h-3.5" /> Copy Streamlabs URL
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadFile('overlay.html')}
                    className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs border border-slate-600 transition flex items-center justify-center gap-1.5 shrink-0 active:scale-95"
                  >
                    <Download className="w-3.5 h-3.5" /> Download OBS File
                  </button>
                </div>
              </div>

              {/* Branding Customization Form */}
              <div className="space-y-4">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                  <div className="flex items-center gap-2">
                    <Settings className="w-4 h-4 text-amber-400" />
                    <h4 className="text-xs font-black text-white uppercase tracking-wider">Customize Overlay Branding</h4>
                  </div>
                  <span className="text-[10px] text-slate-400">
                    {accountSlug ? 'Persists to Account & Live Match' : 'Synced Live to OBS Overlay'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Brand Name */}
                  <div>
                    <label className="text-xs uppercase font-bold text-slate-300 block mb-1">
                      Brand / League Name
                    </label>
                    <input
                      className="w-full min-h-[42px] sm:min-h-0 bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white text-base sm:text-xs font-bold outline-none focus:border-amber-400"
                      value={state.brand || ''}
                      onChange={(e) => syncState({ ...state, brand: e.target.value }, false)}
                      placeholder="e.g. QUEENS POOL ACADEMY"
                    />
                    <span className="text-[10px] text-slate-500 mt-1 block">Displayed on the live broadcast ticker</span>
                  </div>

                  {/* Channel Slug */}
                  <div>
                    <label className="text-xs uppercase font-bold text-slate-300 block mb-1">
                      Channel Room Slug
                    </label>
                    <input
                      className="w-full min-h-[42px] sm:min-h-0 bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-amber-300 font-mono text-base sm:text-xs font-bold outline-none focus:border-amber-400 disabled:opacity-60"
                      value={accountSlug || state.room || ''}
                      disabled={Boolean(accountSlug)}
                      onChange={(e) => {
                        const clean = e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 48);
                        syncState({ ...state, room: clean || 'platnumz-live-match' }, false);
                      }}
                      placeholder="e.g. harare-champions"
                    />
                    <span className="text-[10px] text-slate-500 mt-1 block break-all">
                      {accountSlug
                        ? 'Assigned by Admin Hub for this portal URL'
                        : `OBS URL: /overlay.html?room=${state.room || 'platnumz-live-match'}`}
                    </span>
                  </div>

                  {/* Default Venue */}
                  <div>
                    <label className="text-xs uppercase font-bold text-slate-300 block mb-1">
                      Home Venue / Club Location
                    </label>
                    <input
                      className="w-full min-h-[42px] sm:min-h-0 bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white text-base sm:text-xs outline-none focus:border-amber-400"
                      value={state.venue || ''}
                      onChange={(e) => syncState({ ...state, venue: e.target.value }, false)}
                      placeholder="e.g. BULAWAYO CUE CLUB"
                    />
                  </div>

                  {/* Broadcast Theme Preset */}
                  <div>
                    <label className="text-xs uppercase font-bold text-slate-300 block mb-1">
                      Overlay Theme Preset
                    </label>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {[
                        { id: 'royal' as OverlayThemePreset, name: 'Royal Blue', color: '#0066f6' },
                        { id: 'carbon' as OverlayThemePreset, name: 'Carbon Dark', color: '#334155' },
                        { id: 'emerald' as OverlayThemePreset, name: 'Emerald Baize', color: '#10b981' },
                        { id: 'crimson' as OverlayThemePreset, name: 'Crimson Clash', color: '#ef4444' }
                      ].map((th) => (
                        <button
                          key={th.id}
                          type="button"
                          onClick={() => {
                            syncState({ ...state, overlayTheme: th.id }, true);
                            showToast(`Theme set to ${th.name}`);
                          }}
                          className={`flex items-center gap-1.5 px-2.5 py-2 sm:py-1.5 rounded-lg border text-[11px] font-bold transition ${
                            (state.overlayTheme || 'royal') === th.id
                              ? 'bg-slate-800 text-white border-amber-400'
                              : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white'
                          }`}
                        >
                          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: th.color }} />
                          <span>{th.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Save / Apply Branding Button */}
                <div className="pt-2 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={savingBranding}
                    onClick={async () => {
                      const prev = latestStateRef.current;
                      syncState(prev, true);
                      if (accountSlug) {
                        setSavingBranding(true);
                        try {
                          await updateAccountBranding({
                            brandName: prev.brand,
                            defaultVenue: prev.venue,
                            overlayTheme: (prev.overlayTheme || 'royal') as OverlayThemePreset
                          });
                          showToast('Saved branding to account & live overlay!');
                        } catch (err: any) {
                          showToast(err.message || 'Saved locally, but failed to persist branding.');
                        } finally {
                          setSavingBranding(false);
                        }
                      } else {
                        showToast('Applied branding & channel to live OBS overlay!');
                      }
                    }}
                    className="px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:brightness-110 text-white font-black text-xs shadow-md transition flex items-center gap-2 active:scale-95 disabled:opacity-60"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {savingBranding ? 'Saving…' : 'Save & Apply Branding to Live Scoreboard'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB: ADMIN HUB (Server-Verified Passcode Protected Account & Passcode Creator) */}
        {activeTab === 'admin' && !accountSlug && (
          <div className="max-w-4xl mx-auto space-y-6 animate-in fade-in">
            {adminStatus.loading ? (
              <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-10 text-center space-y-3">
                <RefreshCw className="w-6 h-6 animate-spin mx-auto text-rose-400" />
                <p className="text-xs text-slate-400">Checking Admin Hub security status…</p>
              </div>
            ) : adminStatus.apiUnavailable ? (
              <div className="max-w-lg mx-auto bg-slate-900/95 border border-rose-500/40 rounded-2xl p-6 sm:p-7 shadow-2xl space-y-4">
                <div className="flex items-center gap-3.5 border-b border-slate-800 pb-4">
                  <div className="w-12 h-12 rounded-2xl bg-rose-600/20 border border-rose-500/40 flex items-center justify-center text-rose-400 shrink-0">
                    <ShieldAlert className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-base sm:text-lg font-black text-white">Admin Hub API Unavailable</h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {adminStatus.apiError || 'Could not reach the backend API routes (/api/admin/status).'}
                    </p>
                  </div>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Ensure the latest serverless <span className="font-mono text-amber-300">/api</span> functions and <span className="font-mono text-amber-300">vercel.json</span> are deployed, or use the full workspace server URL.
                </p>
                <button
                  type="button"
                  onClick={() => refreshAdminStatus()}
                  className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-black text-xs shadow-lg shadow-rose-600/30 flex items-center justify-center gap-2 transition active:scale-95"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>Retry Connection</span>
                </button>
              </div>
            ) : !adminStatus.configured ? (
              /* FIRST-RUN ADMIN CLAIM / SETUP */
              <div className="max-w-lg mx-auto bg-slate-900/95 border border-rose-500/40 rounded-2xl p-6 sm:p-7 shadow-2xl space-y-5">
                <div className="flex items-center gap-3.5 border-b border-slate-800 pb-4">
                  <div className="w-12 h-12 rounded-2xl bg-rose-600 flex items-center justify-center text-white shadow-lg shadow-rose-600/30 shrink-0">
                    <Shield className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-base sm:text-lg font-black text-white">Setup Admin Hub Passcode</h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Create the master passcode used to protect account creation &amp; management.
                    </p>
                  </div>
                </div>

                <form onSubmit={handleClaimAdminHub} className="space-y-4">
                  <div>
                    <label className="text-xs uppercase font-bold text-slate-300 block mb-1.5">
                      New Admin Passcode (min 6 characters)
                    </label>
                    <div className="relative">
                      <input
                        type={showAdminPass ? 'text' : 'password'}
                        value={adminClaimInput}
                        onChange={(e) => {
                          setAdminClaimInput(e.target.value);
                          if (adminAuthError) setAdminAuthError(null);
                        }}
                        placeholder="Create strong admin passcode..."
                        className="w-full bg-slate-950 border border-slate-700 rounded-xl pl-3.5 pr-10 py-2.5 text-white font-mono text-sm outline-none focus:border-rose-400"
                      />
                      <button
                        type="button"
                        onClick={() => setShowAdminPass((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white"
                      >
                        {showAdminPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="text-xs uppercase font-bold text-slate-300 block mb-1.5">
                      Confirm Admin Passcode
                    </label>
                    <input
                      type={showAdminPass ? 'text' : 'password'}
                      value={adminClaimConfirm}
                      onChange={(e) => {
                        setAdminClaimConfirm(e.target.value);
                        if (adminAuthError) setAdminAuthError(null);
                      }}
                      placeholder="Re-enter admin passcode..."
                      className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-white font-mono text-sm outline-none focus:border-rose-400"
                    />
                  </div>

                  {adminAuthError && (
                    <div className="bg-red-950/60 border border-red-500/50 rounded-xl px-3 py-2 text-xs text-red-200 font-semibold">
                      {adminAuthError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={adminAuthBusy}
                    className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-black text-xs shadow-lg shadow-rose-600/30 flex items-center justify-center gap-2 transition active:scale-95 disabled:opacity-60"
                  >
                    {adminAuthBusy ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                    <span>Save Passcode &amp; Open Admin Hub</span>
                  </button>
                </form>
              </div>
            ) : !adminUnlocked ? (
              /* LOCKED ADMIN HUB GATE */
              <div className="max-w-lg mx-auto bg-slate-900/95 border border-rose-500/40 rounded-2xl p-6 sm:p-7 shadow-2xl space-y-5">
                <div className="flex items-center gap-3.5 border-b border-slate-800 pb-4">
                  <div className="w-12 h-12 rounded-2xl bg-rose-600 flex items-center justify-center text-white shadow-lg shadow-rose-600/30 shrink-0">
                    <Lock className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-base sm:text-lg font-black text-white">Unlock Admin Hub</h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Enter your Admin Hub passcode to create user accounts, passcodes, and unique URLs.
                    </p>
                  </div>
                </div>

                <form onSubmit={handleUnlockAdminHub} className="space-y-4">
                  <div>
                    <label className="text-xs uppercase font-bold text-slate-300 block mb-1.5">
                      Admin Passcode
                    </label>
                    <div className="relative">
                      <input
                        type={showAdminPass ? 'text' : 'password'}
                        autoFocus
                        value={adminPassInput}
                        onChange={(e) => {
                          setAdminPassInput(e.target.value);
                          if (adminAuthError) setAdminAuthError(null);
                        }}
                        placeholder="Enter Admin Hub passcode..."
                        className="w-full bg-slate-950 border border-slate-700 rounded-xl pl-3.5 pr-10 py-2.5 text-white font-mono text-sm outline-none focus:border-rose-400"
                      />
                      <button
                        type="button"
                        onClick={() => setShowAdminPass((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white"
                      >
                        {showAdminPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {adminAuthError && (
                    <div className="bg-red-950/60 border border-red-500/50 rounded-xl px-3 py-2 text-xs text-red-200 font-semibold">
                      {adminAuthError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={adminAuthBusy}
                    className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-black text-xs shadow-lg shadow-rose-600/30 flex items-center justify-center gap-2 transition active:scale-95 disabled:opacity-60"
                  >
                    {adminAuthBusy ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Unlock className="w-4 h-4" />}
                    <span>{adminAuthBusy ? 'Verifying…' : 'Unlock Admin Hub'}</span>
                  </button>
                </form>
              </div>
            ) : (
              /* UNLOCKED ADMIN HUB COMMAND CENTER */
              <>
                {/* Banner & Metrics */}
                <div className="bg-gradient-to-r from-slate-950 via-rose-950/40 to-slate-950 border border-rose-500/40 rounded-2xl p-5 sm:p-6 shadow-2xl">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-start sm:items-center gap-3.5">
                      <div className="w-12 h-12 rounded-2xl bg-rose-600 flex items-center justify-center font-black text-white text-xl shadow-lg shadow-rose-600/30 shrink-0">
                        <Shield className="w-6 h-6 text-white" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-lg font-black text-white tracking-wide">Admin Hub — Account &amp; URL Manager</h3>
                          <span className="text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 px-2 py-0.5 rounded-full font-bold">
                            Unlocked
                          </span>
                        </div>
                        <p className="text-xs text-slate-300 mt-0.5">
                          Create passcode-protected accounts with isolated <span className="font-mono text-amber-300">/u/&lt;slug&gt;</span> controller links and dedicated OBS overlays.
                        </p>
                        {adminStatus.platform === 'vercel' && adminStatus.persistentStorage === false && (
                          <p className="text-[11px] text-amber-300/90 mt-1">
                            Serverless memory mode active: connect Upstash Redis / Vercel KV (or set ADMIN_PASSCODE) in Vercel Environment Variables to keep created accounts permanently across restarts.
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {!adminStatus.envConfigured && (
                        <button
                          type="button"
                          onClick={() => {
                            setChangeAdminError(null);
                            setShowChangeAdminModal(true);
                          }}
                          className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-bold text-slate-200 transition flex items-center gap-1.5"
                        >
                          <Key className="w-3.5 h-3.5 text-amber-400" /> Change Passcode
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={loadAccountsForAdmin}
                        disabled={loadingAdminAccounts}
                        className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-bold text-slate-200 transition flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${loadingAdminAccounts ? 'animate-spin text-rose-400' : ''}`} />
                        Refresh
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          lockAdminHub();
                          showToast('Admin Hub locked');
                        }}
                        className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-rose-950 border border-slate-700 hover:border-rose-500/40 text-xs font-bold text-slate-200 transition flex items-center gap-1.5"
                      >
                        <Lock className="w-3.5 h-3.5" /> Lock Hub
                      </button>
                    </div>
                  </div>

                  {/* Metrics Row */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 mt-5">
                    <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-3.5">
                      <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Created Accounts</div>
                      <div className="text-2xl font-black text-white mt-1 font-mono">{adminAccounts.length}</div>
                      <div className="text-[10px] text-slate-500 mt-0.5">Unique /u/&lt;slug&gt; URLs</div>
                    </div>

                    <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-3.5">
                      <div className="text-[11px] font-bold text-emerald-400 uppercase tracking-wider flex items-center gap-1">
                        <Check className="w-3.5 h-3.5" /> Active Operators
                      </div>
                      <div className="text-2xl font-black text-emerald-400 mt-1 font-mono">
                        {adminAccounts.filter((a) => a.status !== 'revoked').length}
                      </div>
                      <div className="text-[10px] text-slate-500 mt-0.5">Can unlock &amp; publish scores</div>
                    </div>

                    <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-3.5">
                      <div className="text-[11px] font-bold text-rose-400 uppercase tracking-wider flex items-center gap-1">
                        <ShieldAlert className="w-3.5 h-3.5" /> Revoked Accounts
                      </div>
                      <div className="text-2xl font-black text-rose-400 mt-1 font-mono">
                        {adminAccounts.filter((a) => a.status === 'revoked').length}
                      </div>
                      <div className="text-[10px] text-slate-500 mt-0.5">Access suspended</div>
                    </div>
                  </div>
                </div>

                {/* One-Time Shareable Credentials Banner */}
                {createdCreds && (
                  <div className="bg-gradient-to-r from-emerald-950/90 via-slate-900 to-emerald-950/80 border-2 border-emerald-500/60 rounded-2xl p-4 sm:p-5 shadow-2xl space-y-3 animate-in fade-in">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-emerald-500 text-slate-950 flex items-center justify-center shrink-0">
                          <Check className="w-5 h-5" />
                        </div>
                        <div>
                          <div className="text-xs font-black uppercase text-emerald-300 tracking-wider">
                            {createdCreds.actionLabel}: {createdCreds.displayName}
                          </div>
                          <p className="text-[11px] text-slate-300">
                            Copy these credentials now — passcodes are stored hashed and cannot be viewed later.
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setCreatedCreds(null)}
                        className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                      <div className="bg-slate-950/90 border border-slate-800 rounded-xl p-2.5">
                        <div className="text-[10px] uppercase text-slate-400 font-bold">Controller URL</div>
                        <div className="font-mono text-emerald-300 truncate mt-0.5 select-all">
                          {`${window.location.origin}/u/${createdCreds.slug}`}
                        </div>
                      </div>
                      <div className="bg-slate-950/90 border border-slate-800 rounded-xl p-2.5">
                        <div className="text-[10px] uppercase text-slate-400 font-bold">Passcode</div>
                        <div className="font-mono text-amber-300 font-black mt-0.5 select-all">
                          {createdCreds.passcode}
                        </div>
                      </div>
                      <div className="bg-slate-950/90 border border-slate-800 rounded-xl p-2.5">
                        <div className="text-[10px] uppercase text-slate-400 font-bold">OBS Overlay URL</div>
                        <div className="font-mono text-blue-300 truncate mt-0.5 select-all">
                          {`${window.location.origin}/overlay.html?room=${createdCreds.slug}`}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const origin = window.location.origin;
                          const invite = `Platnumz Scoreboard Account: ${createdCreds.displayName}\nController URL: ${origin}/u/${createdCreds.slug}\nPasscode: ${createdCreds.passcode}\nOBS Overlay URL: ${origin}/overlay.html?room=${createdCreds.slug}`;
                          navigator.clipboard.writeText(invite);
                          showToast('Copied full account invite!');
                        }}
                        className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs transition flex items-center gap-1.5"
                      >
                        <Copy className="w-3.5 h-3.5" /> Copy Full Invite
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(`${window.location.origin}/u/${createdCreds.slug}`);
                          showToast('Copied Controller URL!');
                        }}
                        className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs border border-slate-700 transition flex items-center gap-1.5"
                      >
                        <Link2 className="w-3.5 h-3.5" /> Copy URL Only
                      </button>
                      <button
                        type="button"
                        onClick={() => navigateToAccount(createdCreds.slug)}
                        className="px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs transition flex items-center gap-1.5"
                      >
                        <ExternalLink className="w-3.5 h-3.5" /> Open Portal Now
                      </button>
                    </div>
                  </div>
                )}

                {/* Create New Account & Passcode Card */}
                <form onSubmit={handleCreateAccount} className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4 shadow-xl">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                    <div className="flex items-center gap-2">
                      <UserPlus className="w-4 h-4 text-amber-400" />
                      <h4 className="text-sm font-black text-white uppercase tracking-wider">Create Account &amp; Passcode</h4>
                    </div>
                    <span className="text-[11px] text-slate-400">Generates unique URL + OBS room</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="text-xs uppercase font-bold text-slate-300 block mb-1">
                        Person / Club Name *
                      </label>
                      <input
                        className="w-full min-h-[40px] sm:min-h-0 bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white text-sm sm:text-xs font-bold outline-none focus:border-amber-400"
                        value={newAccName}
                        onChange={(e) => {
                          const val = e.target.value;
                          setNewAccName(val);
                          if (!slugManuallyEdited) {
                            setNewAccSlug(slugifyAccountName(val));
                          }
                          if (createAccError) setCreateAccError(null);
                        }}
                        placeholder="e.g. Table 2 — Bulawayo Club"
                      />
                    </div>

                    <div>
                      <label className="text-xs uppercase font-bold text-slate-300 block mb-1">
                        Unique URL Slug *
                      </label>
                      <div className="flex items-center bg-slate-950 border border-slate-700 rounded-xl overflow-hidden focus-within:border-amber-400">
                        <span className="px-2.5 text-xs font-mono text-slate-400 bg-slate-900 border-r border-slate-800 py-2 shrink-0">
                          /u/
                        </span>
                        <input
                          className="w-full min-h-[40px] sm:min-h-0 bg-transparent px-2.5 py-2 text-amber-300 font-mono text-sm sm:text-xs font-bold outline-none"
                          value={newAccSlug}
                          onChange={(e) => {
                            setSlugManuallyEdited(true);
                            setNewAccSlug(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 48));
                            if (createAccError) setCreateAccError(null);
                          }}
                          placeholder="bulawayo-table-2"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="text-xs uppercase font-bold text-slate-300 block mb-1">
                        Account Passcode *
                      </label>
                      <div className="flex items-center gap-2">
                        <div className="relative flex-1">
                          <input
                            type={showNewAccPass ? 'text' : 'password'}
                            className="w-full min-h-[40px] sm:min-h-0 bg-slate-950 border border-slate-700 rounded-xl pl-3 pr-9 py-2 text-white font-mono text-sm sm:text-xs font-bold outline-none focus:border-amber-400"
                            value={newAccPasscode}
                            onChange={(e) => {
                              setNewAccPasscode(e.target.value);
                              if (createAccError) setCreateAccError(null);
                            }}
                            placeholder="Min 4 chars"
                          />
                          <button
                            type="button"
                            onClick={() => setShowNewAccPass((v) => !v)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                          >
                            {showNewAccPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setNewAccPasscode(generateRandomPasscode());
                            setShowNewAccPass(true);
                          }}
                          className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-amber-300 shrink-0"
                        >
                          Generate
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="text-xs uppercase font-bold text-slate-300 block mb-1">
                        Brand / Ticker Title (Optional)
                      </label>
                      <input
                        className="w-full min-h-[40px] sm:min-h-0 bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white text-sm sm:text-xs outline-none focus:border-amber-400"
                        value={newAccBrand}
                        onChange={(e) => setNewAccBrand(e.target.value)}
                        placeholder="Defaults to operator name"
                      />
                    </div>

                    <div>
                      <label className="text-xs uppercase font-bold text-slate-300 block mb-1">
                        Default Venue (Optional)
                      </label>
                      <input
                        className="w-full min-h-[40px] sm:min-h-0 bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white text-sm sm:text-xs outline-none focus:border-amber-400"
                        value={newAccVenue}
                        onChange={(e) => setNewAccVenue(e.target.value)}
                        placeholder="HARARE, ZIMBABWE"
                      />
                    </div>

                    <div>
                      <label className="text-xs uppercase font-bold text-slate-300 block mb-1">
                        Overlay Theme
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {(
                          [
                            { id: 'royal', label: 'Royal Blue', dot: '#0066f6' },
                            { id: 'carbon', label: 'Carbon', dot: '#475569' },
                            { id: 'emerald', label: 'Emerald', dot: '#10b981' },
                            { id: 'crimson', label: 'Crimson', dot: '#ef4444' }
                          ] as const
                        ).map((th) => (
                          <button
                            key={th.id}
                            type="button"
                            onClick={() => setNewAccTheme(th.id)}
                            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition ${
                              newAccTheme === th.id
                                ? 'bg-slate-800 text-white border-amber-400'
                                : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white'
                            }`}
                          >
                            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: th.dot }} />
                            {th.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Live URL preview */}
                  {newAccSlug && (
                    <div className="bg-slate-950/80 border border-slate-800 rounded-xl px-3.5 py-2.5 text-[11px] text-slate-300 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                      <span>
                        Controller: <strong className="font-mono text-emerald-300">/u/{newAccSlug}</strong>
                      </span>
                      <span>
                        OBS Overlay: <strong className="font-mono text-amber-300">/overlay.html?room={newAccSlug}</strong>
                      </span>
                    </div>
                  )}

                  {createAccError && (
                    <div className="bg-red-950/60 border border-red-500/50 rounded-xl px-3 py-2 text-xs text-red-200 font-semibold">
                      {createAccError}
                    </div>
                  )}

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={creatingAccount}
                      className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 hover:brightness-110 text-slate-950 font-black text-xs shadow-lg shadow-amber-500/20 flex items-center gap-2 transition active:scale-95 disabled:opacity-60"
                    >
                      {creatingAccount ? <RefreshCw className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
                      <span>{creatingAccount ? 'Creating…' : 'Create Account & Generate URL'}</span>
                    </button>
                  </div>
                </form>

                {/* Change Admin Passcode Modal */}
                {showChangeAdminModal && (
                  <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
                    <form
                      onSubmit={handleChangeAdminPasscode}
                      className="bg-slate-900 border-2 border-slate-700 rounded-2xl p-5 sm:p-6 max-w-md w-full shadow-2xl space-y-4"
                    >
                      <div className="flex items-center justify-between">
                        <h4 className="text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
                          <Key className="w-4 h-4 text-amber-400" /> Change Admin Hub Passcode
                        </h4>
                        <button
                          type="button"
                          onClick={() => setShowChangeAdminModal(false)}
                          className="p-1 rounded-lg text-slate-400 hover:text-white"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      <div>
                        <label className="text-xs uppercase font-bold text-slate-300 block mb-1">
                          Current Admin Passcode
                        </label>
                        <input
                          type="password"
                          value={currentAdminPassInput}
                          onChange={(e) => setCurrentAdminPassInput(e.target.value)}
                          className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white font-mono text-xs outline-none focus:border-amber-400"
                        />
                      </div>

                      <div>
                        <label className="text-xs uppercase font-bold text-slate-300 block mb-1">
                          New Admin Passcode (min 6 chars)
                        </label>
                        <input
                          type="password"
                          value={newAdminPassInput}
                          onChange={(e) => setNewAdminPassInput(e.target.value)}
                          className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white font-mono text-xs outline-none focus:border-amber-400"
                        />
                      </div>

                      {changeAdminError && (
                        <div className="bg-red-950/60 border border-red-500/50 rounded-xl px-3 py-2 text-xs text-red-200 font-semibold">
                          {changeAdminError}
                        </div>
                      )}

                      <div className="flex items-center justify-end gap-2 pt-2">
                        <button
                          type="button"
                          onClick={() => setShowChangeAdminModal(false)}
                          className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-300"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={changeAdminBusy}
                          className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs disabled:opacity-50"
                        >
                          {changeAdminBusy ? 'Updating…' : 'Save Passcode'}
                        </button>
                      </div>
                    </form>
                  </div>
                )}

                {/* Reset Account Passcode Modal */}
                {resettingAccount && (
                  <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
                    <form
                      onSubmit={handleConfirmResetPasscode}
                      className="bg-slate-900 border-2 border-amber-500/50 rounded-2xl p-5 sm:p-6 max-w-md w-full shadow-2xl space-y-4"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h4 className="text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
                            <Key className="w-4 h-4 text-amber-400" /> Reset Account Passcode
                          </h4>
                          <p className="text-xs text-slate-400 mt-0.5">
                            Account: <span className="text-white font-bold">{resettingAccount.displayName}</span> (/u/{resettingAccount.slug})
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setResettingAccount(null);
                            setResetPasscodeInput('');
                          }}
                          className="p-1 rounded-lg text-slate-400 hover:text-white"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        <div className="relative flex-1">
                          <input
                            type={showResetPass ? 'text' : 'password'}
                            autoFocus
                            value={resetPasscodeInput}
                            onChange={(e) => setResetPasscodeInput(e.target.value)}
                            placeholder="New passcode (min 4 chars)..."
                            className="w-full bg-slate-950 border border-slate-700 rounded-xl pl-3 pr-9 py-2 text-white font-mono text-xs outline-none focus:border-amber-400"
                          />
                          <button
                            type="button"
                            onClick={() => setShowResetPass((v) => !v)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                          >
                            {showResetPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setResetPasscodeInput(generateRandomPasscode());
                            setShowResetPass(true);
                          }}
                          className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-amber-300"
                        >
                          Generate
                        </button>
                      </div>

                      <div className="flex items-center justify-end gap-2 pt-2">
                        <button
                          type="button"
                          onClick={() => {
                            setResettingAccount(null);
                            setResetPasscodeInput('');
                          }}
                          className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-300"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={actionProcessingSlug === resettingAccount.slug}
                          className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs disabled:opacity-50"
                        >
                          {actionProcessingSlug === resettingAccount.slug ? 'Saving…' : 'Update Passcode'}
                        </button>
                      </div>
                    </form>
                  </div>
                )}

                {/* Revoke Confirmation Modal */}
                {revokingAccount && (
                  <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-slate-900 border-2 border-red-500/60 rounded-2xl p-5 sm:p-6 max-w-md w-full shadow-2xl space-y-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-xl bg-red-600/30 border border-red-500/50 flex items-center justify-center text-red-400">
                            <AlertTriangle className="w-5 h-5" />
                          </div>
                          <div>
                            <h4 className="text-sm font-black text-white uppercase tracking-wider">Confirm Revoke Access</h4>
                            <p className="text-xs text-slate-400">
                              Target: {revokingAccount.displayName} (/u/{revokingAccount.slug})
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setRevokingAccount(null);
                            setRevocationReason('');
                          }}
                          className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      <p className="text-xs text-slate-300 leading-relaxed">
                        Revoking access immediately blocks this account URL from unlocking or publishing score updates.
                      </p>

                      <div>
                        <label className="text-xs uppercase font-bold text-slate-300 block mb-1">
                          Reason (Optional)
                        </label>
                        <input
                          className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white text-xs outline-none focus:border-red-500"
                          placeholder="e.g. Event ended or suspended operator"
                          value={revocationReason}
                          onChange={(e) => setRevocationReason(e.target.value)}
                        />
                      </div>

                      <div className="flex items-center justify-end gap-2 pt-2">
                        <button
                          type="button"
                          onClick={() => {
                            setRevokingAccount(null);
                            setRevocationReason('');
                          }}
                          className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-300 transition"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={handleConfirmRevoke}
                          disabled={actionProcessingSlug === revokingAccount.slug}
                          className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white font-black text-xs shadow-lg shadow-red-600/30 transition flex items-center gap-1.5 disabled:opacity-50"
                        >
                          {actionProcessingSlug === revokingAccount.slug ? (
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <UserX className="w-3.5 h-3.5" />
                          )}
                          Revoke Access
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Delete Confirmation Modal */}
                {deletingAccount && (
                  <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-slate-900 border-2 border-red-500/60 rounded-2xl p-5 sm:p-6 max-w-md w-full shadow-2xl space-y-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h4 className="text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
                            <Trash2 className="w-4 h-4 text-red-400" /> Delete Account
                          </h4>
                          <p className="text-xs text-slate-400 mt-0.5">
                            Permanently remove <strong className="text-white">{deletingAccount.displayName}</strong> (/u/{deletingAccount.slug})?
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setDeletingAccount(null)}
                          className="p-1 rounded-lg text-slate-400 hover:text-white"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      <p className="text-xs text-slate-300 leading-relaxed">
                        The URL <span className="font-mono text-amber-300">/u/{deletingAccount.slug}</span> and its passcode will stop working immediately.
                      </p>

                      <div className="flex items-center justify-end gap-2 pt-2">
                        <button
                          type="button"
                          onClick={() => setDeletingAccount(null)}
                          className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-300"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={handleConfirmDeleteAccount}
                          disabled={actionProcessingSlug === deletingAccount.slug}
                          className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white font-black text-xs flex items-center gap-1.5 disabled:opacity-50"
                        >
                          {actionProcessingSlug === deletingAccount.slug ? (
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                          Delete Permanently
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Accounts Directory */}
                <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4 shadow-xl">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
                    <div>
                      <h4 className="text-sm font-black text-white uppercase tracking-wider flex items-center gap-2">
                        <Users className="w-4 h-4 text-rose-400" /> Managed Operator Accounts
                      </h4>
                      <p className="text-xs text-slate-400 mt-0.5">
                        Each account has its own controller URL, passcode, and isolated OBS room
                      </p>
                    </div>

                    <div className="relative w-full sm:w-64">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={adminSearchQuery}
                        onChange={(e) => setAdminSearchQuery(e.target.value)}
                        placeholder="Search name, slug, brand..."
                        className="w-full min-h-[40px] sm:min-h-0 bg-slate-950 border border-slate-800 rounded-xl pl-8 pr-3 py-1.5 text-base sm:text-xs text-white placeholder-slate-500 outline-none focus:border-rose-500"
                      />
                    </div>
                  </div>

                  {loadingAdminAccounts ? (
                    <div className="py-12 text-center text-slate-400 space-y-2">
                      <RefreshCw className="w-6 h-6 animate-spin mx-auto text-rose-400" />
                      <p className="text-xs">Loading accounts…</p>
                    </div>
                  ) : adminAccounts.length === 0 ? (
                    <div className="py-10 text-center text-slate-400 text-xs">
                      No accounts created yet. Use the form above to generate an operator URL and passcode.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {adminAccounts
                        .filter((acc) => {
                          if (!adminSearchQuery.trim()) return true;
                          const q = adminSearchQuery.toLowerCase();
                          return (
                            acc.displayName.toLowerCase().includes(q) ||
                            acc.slug.toLowerCase().includes(q) ||
                            acc.brandName.toLowerCase().includes(q) ||
                            acc.defaultVenue.toLowerCase().includes(q)
                          );
                        })
                        .map((acc) => {
                          const isItemRevoked = acc.status === 'revoked';
                          const controllerUrl = `${window.location.origin}/u/${acc.slug}`;
                          const accOverlayUrl = `${window.location.origin}/overlay.html?room=${acc.slug}`;

                          return (
                            <div
                              key={acc.id}
                              className={`border rounded-xl p-3.5 sm:p-4 transition flex flex-col gap-3 ${
                                isItemRevoked
                                  ? 'bg-red-950/20 border-red-900/60'
                                  : 'bg-slate-950/70 border-slate-800 hover:border-slate-700'
                              }`}
                            >
                              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                                <div className="flex items-start sm:items-center gap-3 min-w-0">
                                  <div className="w-10 h-10 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center text-sm font-black text-amber-400 shrink-0">
                                    {acc.displayName.charAt(0).toUpperCase()}
                                  </div>

                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="text-sm font-black text-white">{acc.displayName}</span>
                                      {isItemRevoked ? (
                                        <span className="text-[10px] bg-red-500/25 text-red-300 border border-red-500/50 px-2 py-0.5 rounded-full font-black flex items-center gap-1">
                                          <ShieldAlert className="w-3 h-3 text-red-400" /> REVOKED
                                        </span>
                                      ) : (
                                        <span className="text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 px-2 py-0.5 rounded-full font-bold flex items-center gap-1">
                                          <Check className="w-3 h-3 text-emerald-400" /> ACTIVE
                                        </span>
                                      )}
                                    </div>

                                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-[11px] text-slate-400">
                                      <span>
                                        Controller: <strong className="text-emerald-300 font-mono">/u/{acc.slug}</strong>
                                      </span>
                                      <span>•</span>
                                      <span>
                                        OBS: <strong className="text-amber-300 font-mono">/overlay.html?room={acc.slug}</strong>
                                      </span>
                                      <span>•</span>
                                      <span>
                                        Brand: <strong className="text-slate-200">{acc.brandName}</strong>
                                      </span>
                                    </div>

                                    {isItemRevoked && acc.revokedReason && (
                                      <p className="text-[11px] text-red-300/90 mt-1 italic">
                                        Note: "{acc.revokedReason}"
                                      </p>
                                    )}
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      navigator.clipboard.writeText(controllerUrl);
                                      showToast(`Copied /u/${acc.slug}`);
                                    }}
                                    className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-emerald-300 text-xs font-bold transition flex items-center gap-1"
                                    title="Copy account controller URL"
                                  >
                                    <Copy className="w-3.5 h-3.5" /> URL
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => navigateToAccount(acc.slug)}
                                    className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-bold transition flex items-center gap-1"
                                    title="Open account controller portal"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" /> Open
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => {
                                      navigator.clipboard.writeText(accOverlayUrl);
                                      showToast('Copied OBS overlay URL!');
                                    }}
                                    className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-amber-300 text-xs font-bold transition flex items-center gap-1"
                                    title="Copy OBS overlay URL"
                                  >
                                    <Tv className="w-3.5 h-3.5" /> OBS
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => {
                                      setResettingAccount(acc);
                                      setResetPasscodeInput('');
                                    }}
                                    className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-bold transition flex items-center gap-1"
                                    title="Reset account passcode"
                                  >
                                    <Key className="w-3.5 h-3.5 text-amber-400" /> Passcode
                                  </button>

                                  {isItemRevoked ? (
                                    <button
                                      type="button"
                                      onClick={() => handleRestoreAccess(acc)}
                                      disabled={actionProcessingSlug === acc.slug}
                                      className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black transition flex items-center gap-1 disabled:opacity-50"
                                    >
                                      <UserCheck className="w-3.5 h-3.5" /> Restore
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setRevokingAccount(acc)}
                                      disabled={actionProcessingSlug === acc.slug}
                                      className="px-2.5 py-1.5 rounded-lg bg-red-950 hover:bg-red-900/80 text-red-300 border border-red-700/60 text-xs font-bold transition flex items-center gap-1 disabled:opacity-50"
                                    >
                                      <UserX className="w-3.5 h-3.5" /> Revoke
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    onClick={() => setDeletingAccount(acc)}
                                    disabled={actionProcessingSlug === acc.slug}
                                    className="p-1.5 rounded-lg bg-slate-900 hover:bg-red-950 text-slate-400 hover:text-red-300 border border-slate-800 hover:border-red-800 transition disabled:opacity-50"
                                    title="Delete account"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB 3: FLAGS DIRECTORY (ALL WORLD FLAGS) */}
        {activeTab === 'flags' && (
          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 sm:p-6 space-y-5">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <Globe className="w-5 h-5 text-amber-400 shrink-0" />
                  <h3 className="text-sm sm:text-base font-black text-white uppercase tracking-wider">
                    All World Flags ({WORLD_COUNTRIES.length} Countries)
                  </h3>
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  Uniform styled country flags for Zimbabwe and all nations. Assign to Player 1 or Player 2 with one click.
                </p>
              </div>

              <div className="relative w-full md:w-80">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search countries by name or code..."
                  className="w-full min-h-[42px] sm:min-h-0 bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-4 py-2 text-base sm:text-xs text-white outline-none focus:border-amber-400"
                  value={flagSearch}
                  onChange={(e) => setFlagSearch(e.target.value)}
                />
              </div>
            </div>

            {/* Continent / Region Filter Pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 text-xs">
              {['All', 'Africa', 'Europe', 'Americas', 'Asia', 'Oceania'].map((region) => (
                <button
                  key={region}
                  onClick={() => setSelectedRegion(region)}
                  className={`shrink-0 min-h-[36px] sm:min-h-0 px-3 py-1.5 rounded-lg font-bold transition whitespace-nowrap ${
                    selectedRegion === region
                      ? 'bg-amber-400 text-slate-950 shadow'
                      : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {region} {region === 'All' ? `(${WORLD_COUNTRIES.length})` : ''}
                </button>
              ))}
            </div>

            {/* Countries Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-3.5 max-h-[550px] overflow-y-auto p-1">
              {filteredCountries.map((c) => (
                <div
                  key={c.code}
                  className="bg-slate-950 border border-slate-800/90 hover:border-amber-400/50 rounded-xl p-2.5 sm:p-3 flex flex-col items-center text-center transition group shadow-sm"
                >
                  <div className="my-1">
                    <FlagBadge codeOrFlag={c.code} alt={c.name} size="md" />
                  </div>
                  <span className="text-xs font-bold text-white truncate w-full mt-1.5 group-hover:text-amber-300">
                    {c.name}
                  </span>
                  <span className="text-[10px] text-slate-400 font-mono mb-2">
                    {c.code} · {c.region}
                  </span>

                  <div className="grid grid-cols-2 gap-1.5 w-full mt-auto">
                    <button
                      onClick={() => {
                        const prev = latestStateRef.current;
                        const updated = { ...prev, flag1: c.flag, updatedAt: getNextTs(prev.updatedAt) };
                        syncState(updated, true);
                        showToast(`P1 Flag set to ${c.name}`);
                      }}
                      className="min-h-[32px] sm:min-h-0 py-1.5 sm:py-1 rounded bg-slate-800 hover:bg-amber-400 hover:text-slate-950 text-[10px] font-bold text-slate-300 transition"
                      title={`Assign ${c.name} to Player 1`}
                    >
                      Set P1
                    </button>
                    <button
                      onClick={() => {
                        const prev = latestStateRef.current;
                        const updated = { ...prev, flag2: c.flag, updatedAt: getNextTs(prev.updatedAt) };
                        syncState(updated, true);
                        showToast(`P2 Flag set to ${c.name}`);
                      }}
                      className="min-h-[32px] sm:min-h-0 py-1.5 sm:py-1 rounded bg-slate-800 hover:bg-amber-400 hover:text-slate-950 text-[10px] font-bold text-slate-300 transition"
                      title={`Assign ${c.name} to Player 2`}
                    >
                      Set P2
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 4: STANDALONE APP & LINUX MINT INSTALL HUB */}
        {activeTab === 'install' && (
          <div className="max-w-3xl mx-auto space-y-6">

            {/* LINUX MINT SPECIALTY CARD */}
            <div className="bg-gradient-to-b from-slate-900 via-emerald-950/20 to-slate-900 border-2 border-emerald-500/40 rounded-2xl p-6 space-y-5 shadow-2xl relative overflow-hidden">
              <div className="absolute top-0 right-0 w-32 h-32 bg-emerald-500/5 rounded-full blur-2xl pointer-events-none" />

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-emerald-400 via-emerald-600 to-teal-800 flex items-center justify-center font-black text-slate-950 text-2xl shadow-lg shadow-emerald-500/20">
                    🌿
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-lg font-black text-white">Linux Mint Desktop Installation</h3>
                      <span className="text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 px-2 py-0.5 rounded-full font-bold">
                        CINNAMON · MATE · XFCE
                      </span>
                    </div>
                    <p className="text-xs text-slate-400">
                      Native desktop launcher, Cinnamon start menu entry, and transparent OBS Studio integration.
                    </p>
                  </div>
                </div>

                <button
                  onClick={() => downloadFile('install-linux-mint.sh')}
                  className="px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs shadow-md transition flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> Download install.sh
                </button>
              </div>

              {/* METHOD 1: 1-Line Terminal Command */}
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-black uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                    <Terminal className="w-4 h-4 text-emerald-400 shrink-0" /> Method 1: Instant Terminal Command (Recommended)
                  </span>
                  <button
                    onClick={() => {
                      const cmd = `curl -sSL ${window.location.origin}/install-linux-mint.sh | bash`;
                      navigator.clipboard.writeText(cmd);
                      showToast('Copied Linux Mint Install Command!');
                    }}
                    className="text-[11px] font-bold text-amber-300 hover:text-white bg-slate-900 border border-slate-700 px-2.5 py-1 rounded-lg flex items-center gap-1 transition active:scale-95 shrink-0"
                  >
                    <Copy className="w-3 h-3" /> Copy Command
                  </button>
                </div>

                <p className="text-xs text-slate-300">
                  Open your terminal on Linux Mint (<kbd className="bg-slate-900 px-1.5 py-0.5 rounded font-mono text-amber-300 text-[11px]">Ctrl+Alt+T</kbd>) and paste:
                </p>

                <div className="bg-slate-900/90 border border-emerald-500/30 rounded-xl p-3 font-mono text-xs text-emerald-300 break-all select-all flex items-center justify-between gap-2 shadow-inner">
                  <code>curl -sSL {typeof window !== 'undefined' ? window.location.origin : 'https://...'}/install-linux-mint.sh | bash</code>
                </div>

                <div className="text-[11px] text-slate-400 grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  <div className="flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>Creates Desktop & Mint Menu icons</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>Enables Cinnamon Desktop Trust permission</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>Downloads 512×512 HD application logo</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>Right-click menu: Controller & OBS Overlay</span>
                  </div>
                </div>
              </div>

              {/* METHOD 2: Linux Mint Web App Manager */}
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-black uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                    <Monitor className="w-4 h-4 text-amber-400 shrink-0" /> Method 2: Linux Mint Web App Manager (Built-in GUI)
                  </span>
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(window.location.origin);
                      showToast('Copied App URL!');
                    }}
                    className="text-[11px] font-bold text-amber-300 hover:text-white bg-slate-900 border border-slate-700 px-2.5 py-1 rounded-lg flex items-center gap-1 transition active:scale-95 shrink-0"
                  >
                    <Copy className="w-3 h-3" /> Copy URL
                  </button>
                </div>

                <div className="space-y-2 text-xs text-slate-300">
                  <div className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-full bg-slate-800 text-amber-400 flex items-center justify-center font-bold text-[11px] shrink-0 border border-slate-700">1</span>
                    <span>Click <strong>Linux Mint Menu</strong>, search for <strong>"Web App Manager"</strong> (pre-installed on Mint) and launch it.</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-full bg-slate-800 text-amber-400 flex items-center justify-center font-bold text-[11px] shrink-0 border border-slate-700">2</span>
                    <span>Click the <strong>+</strong> button at the bottom left to create a new Web App.</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-full bg-slate-800 text-amber-400 flex items-center justify-center font-bold text-[11px] shrink-0 border border-slate-700">3</span>
                    <span className="min-w-0 break-words">Fill in <strong>Name:</strong> <code className="text-amber-300 font-mono">Platnumz Scoreboard</code> and <strong>Address:</strong> <code className="text-amber-300 font-mono break-all">{typeof window !== 'undefined' ? window.location.origin : '...'}</code>.</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-full bg-slate-800 text-amber-400 flex items-center justify-center font-bold text-[11px] shrink-0 border border-slate-700">4</span>
                    <span>Category: <strong>Games</strong> or <strong>Audio & Video</strong> ➔ Click <strong>OK</strong>. Platnumz Scoreboard will now appear in your Mint application menu!</span>
                  </div>
                </div>
              </div>

              {/* METHOD 3: Direct Desktop File Download */}
              <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="text-xs font-black uppercase tracking-wider text-slate-300 block">
                    Method 3: Direct .desktop Launcher File
                  </span>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Download <code className="text-amber-300 font-mono">platnumz-scoreboard.desktop</code> and place it into <code className="text-slate-300 font-mono break-all">~/.local/share/applications/</code> or on your Desktop.
                  </p>
                </div>
                <button
                  onClick={() => downloadFile('platnumz-scoreboard.desktop')}
                  className="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold border border-slate-700 flex items-center gap-1.5 transition"
                >
                  <Download className="w-3.5 h-3.5" /> Download .desktop File
                </button>
              </div>
            </div>

            {/* PWA & OTHER PLATFORMS HUB */}
            <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-6 space-y-5 shadow-2xl">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-400 via-amber-600 to-blue-700 flex items-center justify-center font-black text-slate-950 text-2xl shadow-lg shadow-amber-500/20 shrink-0">
                  P
                </div>
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg font-black text-white">Browser & Mobile Standalone Installation (PWA)</h3>
                  <p className="text-xs text-slate-400">Install Platnumz Scoreboard on your phone, tablet, or PC to run full-screen without browser URL bars.</p>
                </div>
              </div>

              {/* Status Box */}
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="text-xs font-bold text-slate-400 uppercase tracking-wider">Current App State:</div>
                  <div className="text-sm font-black text-white mt-0.5">
                    {isInstalled ? '✅ Running as Standalone App (Installed)' : '🌐 Running in Web Browser (Installable)'}
                  </div>
                </div>

                {!isInstalled && isInstallable && (
                  <button
                    onClick={install}
                    className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-emerald-600 hover:brightness-110 text-white font-black text-xs shadow-md transition flex items-center gap-1.5"
                  >
                    <Download className="w-4 h-4" /> Install Now
                  </button>
                )}

                {!isInstalled && isIOS && (
                  <button
                    onClick={() => setShowIOSGuide(true)}
                    className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs shadow-md transition flex items-center gap-1.5"
                  >
                    <Smartphone className="w-4 h-4" /> iOS Install
                  </button>
                )}
              </div>

              {/* Platform Installation Guide Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-slate-950/60 border border-slate-800/80 rounded-xl p-4 space-y-2">
                  <div className="text-xs font-black text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
                    📱 Android & Google Chrome
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Tap the <strong>"Install App"</strong> button above, or open the Chrome menu (⋮) and select <strong>"Install application"</strong> or <strong>"Add to Home screen"</strong>.
                  </p>
                </div>

                <div className="bg-slate-950/60 border border-slate-800/80 rounded-xl p-4 space-y-2">
                  <div className="text-xs font-black text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
                    🍎 Apple iPhone & iPad (Safari)
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Tap Safari's <strong>Share</strong> button, then scroll down and tap <strong>"Add to Home Screen"</strong>. It launches as a full-screen app without Safari address bars.
                  </p>
                </div>

                <div className="bg-slate-950/60 border border-slate-800/80 rounded-xl p-4 space-y-2">
                  <div className="text-xs font-black text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
                    💻 Windows & Mac (Chrome / Edge)
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Click the install icon in the address bar (or the <strong>"Install App"</strong> button) to install Platnumz Scoreboard into your Windows Start Menu or Mac Applications.
                  </p>
                </div>

                <div className="bg-slate-950/60 border border-slate-800/80 rounded-xl p-4 space-y-2">
                  <div className="text-xs font-black text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
                    ⚡ Offline & Low-Latency Support
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Service Worker precaches the application assets so referees and streamers can operate matches smoothly even if internet coverage drops.
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: GITHUB SYNC */}
        {activeTab === 'github' && (
          <div className="max-w-3xl mx-auto space-y-6">
            <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-6 space-y-5 shadow-2xl">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center shrink-0">
                    <Github className="w-6 h-6 text-white" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm sm:text-base font-black text-white truncate">kravowork-hub/Platnumz-Scoreboard</h3>
                    <p className="text-xs text-slate-400">Branch: <span className="text-amber-400 font-mono">main</span></p>
                  </div>
                </div>

                <button
                  onClick={fetchGitStatus}
                  disabled={gitLoading}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 flex items-center gap-1.5 border border-slate-700 shrink-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${gitLoading ? 'animate-spin' : ''}`} /> Refresh
                </button>
              </div>

              {/* Status Display */}
              {gitStatusData && (
                <div className="space-y-3">
                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 font-mono text-xs overflow-x-auto">
                    <div className="text-slate-400 text-[11px] mb-1">Recent Commits:</div>
                    <pre className="text-amber-300/90 whitespace-pre-wrap break-words">{gitStatusData.log || 'No commits yet.'}</pre>
                  </div>
                </div>
              )}

              {/* Git Push Action */}
              <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 space-y-3">
                <h4 className="text-xs font-black text-amber-400 uppercase tracking-wider">
                  Push Local Updates to GitHub Repository
                </h4>
                <p className="text-xs text-slate-400">
                  Provide a GitHub Personal Access Token (with repo scope) to push all improvements to your GitHub repo.
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="password"
                    placeholder="ghp_xxxxxxxxxxxxxxxxxxxx"
                    className="flex-1 min-h-[42px] sm:min-h-0 bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-base sm:text-xs text-white font-mono outline-none focus:border-amber-400"
                    value={githubToken}
                    onChange={(e) => setGithubToken(e.target.value)}
                  />
                  <button
                    onClick={handleGitPush}
                    disabled={gitLoading}
                    className="min-h-[42px] sm:min-h-0 px-4 py-2 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 hover:brightness-110 text-slate-950 font-black text-xs shadow-md transition disabled:opacity-50 shrink-0"
                  >
                    {gitLoading ? 'Pushing…' : 'Push to GitHub'}
                  </button>
                </div>

                {gitOutput && (
                  <div
                    className={`p-3 rounded-xl text-xs font-mono ${
                      gitOutput.success
                        ? 'bg-emerald-950/80 border border-emerald-500 text-emerald-200'
                        : 'bg-red-950/80 border border-red-500 text-red-200'
                    }`}
                  >
                    {gitOutput.message}
                  </div>
                )}
              </div>

              {/* Download standalone files */}
              <div className="border-t border-slate-800 pt-4">
                <div className="text-xs font-black text-slate-300 uppercase tracking-wider mb-2">
                  Direct File Downloads
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => downloadFile('overlay.html')}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold border border-slate-700 flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" /> overlay.html
                  </button>
                  <button
                    onClick={() => downloadFile('index.html')}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold border border-slate-700 flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" /> index.html
                  </button>
                  <button
                    onClick={() => downloadFile('README.md')}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold border border-slate-700 flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" /> README.md
                  </button>
                  <button
                    onClick={() => downloadFile('install-linux-mint.sh')}
                    className="px-3 py-1.5 rounded-lg bg-emerald-950/70 border border-emerald-600/50 hover:bg-emerald-900 text-emerald-200 text-xs font-bold flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" /> install-linux-mint.sh
                  </button>
                  <button
                    onClick={() => downloadFile('platnumz-scoreboard.desktop')}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold border border-slate-700 flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" /> platnumz-scoreboard.desktop
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

      </main>
    </div>
  );
}
