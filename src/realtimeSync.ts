import Paho from 'paho-mqtt';
import { ScoreState } from './App';
import { db, OperationType, buildFirestoreErrorInfo } from './firebase';
import { doc, onSnapshot, Unsubscribe } from 'firebase/firestore';

export type SyncStatus = 'connected' | 'syncing' | 'offline';
export type SyncMode = 'auto' | 'local' | 'cloud';

export interface SyncEngineOptions {
  onStateReceived: (state: ScoreState) => void;
  onStatusChange?: (status: SyncStatus) => void;
  onSyncError?: (message: string) => void;
  initialSyncMode?: SyncMode;
  authToken?: string | null;
  isolatedRoom?: string | null;
}

const BROKERS = [
  { host: 'broker.emqx.io', port: 8084, path: '/mqtt' },
  { host: 'broker.hivemq.com', port: 8884, path: '/mqtt' }
];

function sanitizeChannelSlug(raw: string): string {
  const cleaned = (raw || 'platnumz-live-match').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  return cleaned || 'platnumz-live-match';
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(num)));
}

function trimStr(val: unknown, maxLen: number, fallback: string = ''): string {
  if (val === undefined || val === null) return fallback;
  return String(val).slice(0, maxLen);
}

export class RealtimeSyncEngine {
  private mqttClient: Paho.Client | null = null;
  private ws: WebSocket | null = null;
  private firestoreUnsub: Unsubscribe | null = null;
  private authUnsub: (() => void) | null = null;

  private currentRoom: string = '';
  private currentBrokerIndex = 0;
  private mqttConnected = false;
  private mqttConnecting = false;
  private wsConnected = false;
  private wsConnecting = false;
  private firestoreConnected = false;
  private sseConnected = false;

  private mqttReconnectTimer: any = null;
  private wsReconnectTimer: any = null;
  private wsHeartbeatTimer: any = null;
  private wsReconnectAttempt = 0;
  private firestoreRetryTimer: any = null;
  private primaryBrokerResetTimer: any = null;

  private broadcastChannel: BroadcastChannel | null = null;
  private onStateReceived: (state: ScoreState) => void;
  private onStatusChange?: (status: SyncStatus) => void;
  private onSyncError?: (message: string) => void;

  private pendingMqttState: ScoreState | null = null;
  private pendingWsState: ScoreState | null = null;
  private clientId: string;
  private destroyed = false;

  private firestoreTimer: any = null;
  private pendingFirestoreWrite: { channel: string; data: Record<string, any> } | null = null;
  private httpTimer: any = null;
  private pendingHttpState: { room: string; state: ScoreState } | null = null;
  private lastSeenTime = 1;
  private lastReportedStatus: SyncStatus | null = null;
  private syncMode: SyncMode = 'auto';
  private latestPublishedState: ScoreState | null = null;
  private lastSyncReplyAt = 0;
  private authToken: string | null = null;
  private isolatedRoom: string | null = null;

  constructor(options: SyncEngineOptions) {
    this.onStateReceived = options.onStateReceived;
    this.onStatusChange = options.onStatusChange;
    this.onSyncError = options.onSyncError;
    this.syncMode = options.initialSyncMode || 'auto';
    this.authToken = options.authToken || null;
    this.isolatedRoom = options.isolatedRoom || null;
    this.clientId = 'platnumz_' + Math.random().toString(36).substring(2, 10);

    try {
      if (typeof BroadcastChannel !== 'undefined') {
        this.broadcastChannel = new BroadcastChannel('platnumz_scoreboard_bus');
        this.broadcastChannel.onmessage = (event) => {
          if (event.data && typeof event.data === 'object') {
            if (!event.data.room || event.data.room === this.currentRoom) {
              this.emitIncomingState(event.data);
            }
          }
        };
      }
    } catch (e) {}

    if (typeof window !== 'undefined') {
      try {
        const storageKey = this.isolatedRoom
          ? `platnumz_state_${this.isolatedRoom}`
          : 'platnumz-scoreboard-state';
        const raw = localStorage.getItem(storageKey);
        if (raw) {
          const parsed = JSON.parse(raw);
          const t = Number(parsed?.updatedAt) || 0;
          if (t > this.lastSeenTime) {
            this.lastSeenTime = t;
          }
        }
      } catch (e) {}

      window.addEventListener('storage', this.handleStorageEvent);
      window.addEventListener('online', this.handleNetworkRestore);
      window.addEventListener('offline', this.handleNetworkOffline);
      window.addEventListener('focus', this.handleVisibilityOrFocus);
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }
  }

  public setAuthToken(token: string | null) {
    this.authToken = token || null;
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.currentRoom) {
      try {
        this.ws.send(JSON.stringify({
          type: 'join',
          room: this.currentRoom,
          ...(this.authToken ? { token: this.authToken } : {})
        }));
      } catch (e) {}
    }
  }

  public notifyRemoteTime(ts: number) {
    if (Number.isFinite(ts) && ts > this.lastSeenTime) {
      this.lastSeenTime = ts;
    }
  }

  public getNextTimestamp(prevTime: number = 0): number {
    const next = Math.max(Date.now(), (Number(prevTime) || 0) + 1, this.lastSeenTime + 1);
    this.lastSeenTime = next;
    return next;
  }

  public setSseConnected(connected: boolean) {
    this.sseConnected = connected;
    this.updateStatus();
  }

  public getSyncMode(): SyncMode {
    return this.syncMode;
  }

  public setSyncMode(mode: SyncMode) {
    this.syncMode = mode;
    if (mode === 'local') {
      if (this.mqttReconnectTimer) {
        clearTimeout(this.mqttReconnectTimer);
        this.mqttReconnectTimer = null;
      }
      if (this.mqttClient) {
        try {
          if (this.mqttClient.isConnected()) this.mqttClient.disconnect();
        } catch (e) {}
        this.mqttClient = null;
      }
      this.mqttConnected = false;
      this.mqttConnecting = false;
      this.updateStatus();
    } else {
      if (!this.mqttConnected && !this.mqttConnecting && this.currentRoom) {
        this.connectMqtt();
      }
    }
  }

  private emitIncomingState(data: any) {
    if (!data || typeof data !== 'object') return;
    const incomingTime = Number(data.updatedAt) || 0;
    if (incomingTime > this.lastSeenTime) {
      this.lastSeenTime = incomingTime;
    }
    this.onStateReceived(data as ScoreState);
  }

  private updateStatus(forceSyncing: boolean = false) {
    if (this.destroyed) return;
    const online = typeof navigator === 'undefined' ? true : navigator.onLine;
    let next: SyncStatus;

    if (!online) {
      next = 'offline';
    } else if (forceSyncing) {
      next = 'syncing';
    } else if (this.wsConnected || this.firestoreConnected || this.sseConnected || this.mqttConnected) {
      next = 'connected';
    } else if (this.wsConnecting || this.mqttConnecting) {
      next = 'syncing';
    } else {
      next = 'offline';
    }

    if (next !== this.lastReportedStatus) {
      this.lastReportedStatus = next;
      this.onStatusChange?.(next);
    }
  }

  private handleStorageEvent = (e: StorageEvent) => {
    const isRoomKey = e.key === `platnumz_state_${this.currentRoom}`;
    const isGlobalKey = !this.isolatedRoom && e.key === 'platnumz-scoreboard-state';
    if ((isGlobalKey || isRoomKey) && e.newValue) {
      try {
        const parsed = JSON.parse(e.newValue);
        if (parsed && typeof parsed === 'object') {
          if (e.key === 'platnumz-scoreboard-state' && parsed.room && this.currentRoom && parsed.room !== this.currentRoom) {
            return;
          }
          this.emitIncomingState(parsed);
        }
      } catch (err) {}
    }
  };

  private handleNetworkOffline = () => {
    this.wsConnected = false;
    this.mqttConnected = false;
    this.updateStatus();
  };

  private handleNetworkRestore = () => {
    this.reconnectNow();
  };

  private handleVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      this.handleVisibilityOrFocus();
    }
  };

  private handleVisibilityOrFocus = () => {
    if (this.destroyed) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    if (!this.wsConnected && !this.wsConnecting) {
      this.connectWebSocket();
    }
    if (!this.mqttConnected && !this.mqttConnecting) {
      this.connectMqtt();
    }
    if (!this.firestoreConnected && this.currentRoom) {
      this.subscribeFirestore(this.currentRoom);
    }
    this.pullServerState();
  };

  public reconnectNow() {
    if (this.destroyed) return;
    if (this.wsReconnectTimer) {
      clearTimeout(this.wsReconnectTimer);
      this.wsReconnectTimer = null;
    }
    if (this.mqttReconnectTimer) {
      clearTimeout(this.mqttReconnectTimer);
      this.mqttReconnectTimer = null;
    }
    this.wsReconnectAttempt = 0;
    this.currentBrokerIndex = 0;
    this.updateStatus(true);
    this.connectWebSocket();
    this.connectMqtt();
    if (this.currentRoom) {
      this.subscribeFirestore(this.currentRoom);
      this.pullServerState();
    }
  }

  public pullServerState() {
    if (this.destroyed || typeof window === 'undefined' || !this.currentRoom) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    fetch(`/api/sync/${encodeURIComponent(this.currentRoom)}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && data.success && data.state) {
          this.emitIncomingState(data.state);
        }
      })
      .catch(() => {});
  }

  public setRoom(roomName: string) {
    const cleanRoom = (roomName || 'platnumz-live-match').trim().slice(0, 80) || 'platnumz-live-match';
    if (this.currentRoom === cleanRoom) return;

    if (this.mqttConnected && this.mqttClient && this.currentRoom) {
      try {
        this.mqttClient.unsubscribe(this.getTopic(this.currentRoom));
      } catch (e) {}
    }

    this.currentRoom = cleanRoom;

    // 1. Update WebSocket room subscription immediately if open, else connect
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({
          type: 'join',
          room: cleanRoom,
          ...(this.authToken ? { token: this.authToken } : {})
        }));
      } catch (e) {
        this.connectWebSocket();
      }
    } else {
      this.connectWebSocket();
    }

    // 2. Subscribe to Cloud Firestore room document in real time
    this.subscribeFirestore(cleanRoom);

    // 3. Connect/resubscribe MQTT
    this.currentBrokerIndex = 0;
    this.connectMqtt();
  }

  private getTopic(room: string): string {
    return `platnumz/scoreboard/v2/${encodeURIComponent(room || 'platnumz-live-match')}`;
  }

  // Same-origin WebSocket client (/ws)
  private connectWebSocket() {
    if (this.destroyed || typeof window === 'undefined') return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.updateStatus();
      return;
    }

    if (this.wsReconnectTimer) {
      clearTimeout(this.wsReconnectTimer);
      this.wsReconnectTimer = null;
    }
    if (this.wsHeartbeatTimer) {
      clearInterval(this.wsHeartbeatTimer);
      this.wsHeartbeatTimer = null;
    }

    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onerror = null;
        this.ws.onclose = null;
        if (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING) {
          this.ws.close();
        }
      } catch (e) {}
      this.ws = null;
    }

    this.wsConnected = false;
    this.wsConnecting = true;
    this.updateStatus();

    try {
      const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const roomParam = encodeURIComponent(this.currentRoom || 'platnumz-live-match');
      const socket = new WebSocket(`${wsProto}//${window.location.host}/ws?room=${roomParam}`);
      this.ws = socket;

      socket.onopen = () => {
        if (this.destroyed || this.ws !== socket) return;
        this.wsConnecting = false;
        this.wsConnected = true;
        this.wsReconnectAttempt = 0;
        this.updateStatus();

        try {
          socket.send(JSON.stringify({
            type: 'join',
            room: this.currentRoom || 'platnumz-live-match',
            ...(this.authToken ? { token: this.authToken } : {})
          }));
        } catch (e) {}

        if (this.pendingWsState) {
          const pending = this.pendingWsState;
          this.pendingWsState = null;
          try {
            socket.send(
              JSON.stringify({
                type: 'state',
                room: pending.room || this.currentRoom || 'platnumz-live-match',
                state: pending,
                ...(this.authToken ? { token: this.authToken } : {})
              })
            );
          } catch (e) {
            this.pendingWsState = pending;
          }
        }

        if (this.wsHeartbeatTimer) clearInterval(this.wsHeartbeatTimer);
        this.wsHeartbeatTimer = setInterval(() => {
          if (socket.readyState === WebSocket.OPEN) {
            try {
              socket.send(JSON.stringify({ type: 'ping' }));
            } catch (e) {}
          }
        }, 25000);
      };

      socket.onmessage = (event) => {
        if (this.destroyed) return;
        try {
          const msg = JSON.parse(event.data);
          if (msg && msg.type === 'state' && msg.state && typeof msg.state === 'object') {
            this.emitIncomingState(msg.state);
          }
        } catch (e) {}
      };

      socket.onerror = () => {
        this.wsConnecting = false;
      };

      socket.onclose = () => {
        if (this.wsHeartbeatTimer) {
          clearInterval(this.wsHeartbeatTimer);
          this.wsHeartbeatTimer = null;
        }
        if (this.ws !== socket) return;
        this.wsConnected = false;
        this.wsConnecting = false;
        this.ws = null;
        this.updateStatus();
        this.scheduleWsReconnect();
      };
    } catch (e) {
      this.wsConnected = false;
      this.wsConnecting = false;
      this.updateStatus();
      this.scheduleWsReconnect();
    }
  }

  private scheduleWsReconnect() {
    if (this.destroyed || this.wsReconnectTimer) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const delays = [1000, 2000, 4000, 8000, 10000];
    const delay = delays[Math.min(this.wsReconnectAttempt, delays.length - 1)];
    this.wsReconnectAttempt++;
    this.wsReconnectTimer = setTimeout(() => {
      this.wsReconnectTimer = null;
      this.connectWebSocket();
    }, delay);
  }

  // Cloud Firestore Real-time Listener for cross-device / mobile <-> desktop sync
  private subscribeFirestore(roomName: string) {
    if (this.destroyed || !db) return;

    if (this.firestoreUnsub) {
      this.firestoreUnsub();
      this.firestoreUnsub = null;
    }
    if (this.firestoreRetryTimer) {
      clearTimeout(this.firestoreRetryTimer);
      this.firestoreRetryTimer = null;
    }

    const cleanChannel = sanitizeChannelSlug(roomName);
    const channelPath = `channels/${cleanChannel}`;
    try {
      const channelRef = doc(db, 'channels', cleanChannel);
      this.firestoreUnsub = onSnapshot(
        channelRef,
        (snapshot) => {
          this.firestoreConnected = true;
          this.updateStatus();
          if (snapshot.exists()) {
            const data = snapshot.data();
            if (data && typeof data === 'object') {
              this.emitIncomingState({
                ...data,
                room: roomName || data.channelSlug || cleanChannel
              });
            }
          }
        },
        (error) => {
          this.firestoreConnected = false;
          this.updateStatus();
          const info = buildFirestoreErrorInfo(error, OperationType.GET, channelPath);
          console.warn('[Firestore Listener] Snapshot notice:', JSON.stringify(info));
          if (!this.destroyed && !this.firestoreRetryTimer) {
            this.firestoreRetryTimer = setTimeout(() => {
              this.firestoreRetryTimer = null;
              if (this.currentRoom) this.subscribeFirestore(this.currentRoom);
            }, 6000);
          }
        }
      );
    } catch (e) {
      this.firestoreConnected = false;
      this.updateStatus();
    }
  }

  // MQTT public relay (works cross-origin cleanly, primary broker.emqx.io)
  public connect() {
    this.connectMqtt();
  }

  private connectMqtt() {
    if (this.destroyed || typeof window === 'undefined') return;
    if (this.syncMode === 'local') {
      this.mqttConnected = false;
      this.mqttConnecting = false;
      this.updateStatus();
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.updateStatus();
      return;
    }

    if (this.mqttReconnectTimer) {
      clearTimeout(this.mqttReconnectTimer);
      this.mqttReconnectTimer = null;
    }

    if (this.mqttClient) {
      try {
        if (this.mqttClient.isConnected()) {
          this.mqttClient.disconnect();
        }
      } catch (e) {}
      this.mqttClient = null;
    }

    this.mqttConnected = false;
    this.mqttConnecting = true;
    this.updateStatus();

    const broker = BROKERS[this.currentBrokerIndex % BROKERS.length];

    try {
      const client = new Paho.Client(broker.host, broker.port, broker.path, this.clientId);
      this.mqttClient = client;

      client.onConnectionLost = () => {
        if (this.mqttClient !== client) return;
        this.mqttConnected = false;
        this.mqttConnecting = false;
        this.updateStatus();
        this.scheduleMqttReconnect();
      };

      client.onMessageArrived = (message) => {
        try {
          const payload = message.payloadString;
          if (payload) {
            const data = JSON.parse(payload);
            if (data && typeof data === 'object') {
              this.mqttConnected = true;
              // Ignore self-echoes and ignore retained messages on shared public room or when controller already holds active state
              if (data._senderId && data._senderId === this.clientId) {
                this.updateStatus();
                return;
              }
              if (data._syncRequest === true) {
                const now = Date.now();
                if (now - this.lastSyncReplyAt > 1200) {
                  let replyState = this.latestPublishedState;
                  if (!replyState || (replyState.room && replyState.room !== this.currentRoom)) {
                    try {
                      const raw = localStorage.getItem(`platnumz_state_${this.currentRoom}`);
                      if (raw) {
                        const parsed = JSON.parse(raw);
                        if (parsed && Number(parsed.updatedAt) > 1) replyState = parsed;
                      }
                    } catch (e) {}
                  }
                  if (replyState && Number(replyState.updatedAt) > 1) {
                    this.lastSyncReplyAt = now;
                    this.sendMqtt(replyState);
                  }
                }
                this.updateStatus();
                return;
              }
              const isRetained = Boolean((message as any).retained);
              if (isRetained && (this.currentRoom === 'platnumz-live-match' || this.lastSeenTime > 1)) {
                this.updateStatus();
                return;
              }
              delete data._senderId;
              this.emitIncomingState(data);
              this.updateStatus();
            }
          }
        } catch (e) {}
      };

      client.connect({
        useSSL: true,
        timeout: 5,
        keepAliveInterval: 25,
        cleanSession: true,
        onSuccess: () => {
          if (this.destroyed || this.mqttClient !== client) return;
          this.mqttConnecting = false;
          this.mqttConnected = true;
          this.updateStatus();
          const topic = this.getTopic(this.currentRoom);
          try {
            client.subscribe(topic, { qos: 1 });
          } catch (e) {}

          // If connected to secondary fallback broker, periodically try returning to primary
          if (this.currentBrokerIndex % BROKERS.length !== 0) {
            if (this.primaryBrokerResetTimer) clearTimeout(this.primaryBrokerResetTimer);
            this.primaryBrokerResetTimer = setTimeout(() => {
              this.primaryBrokerResetTimer = null;
              if (!this.destroyed) {
                this.currentBrokerIndex = 0;
              }
            }, 60000);
          }

          if (this.pendingMqttState) {
            const state = this.pendingMqttState;
            this.pendingMqttState = null;
            this.sendMqtt(state);
          }
        },
        onFailure: () => {
          if (this.mqttClient !== client) return;
          this.mqttConnected = false;
          this.mqttConnecting = false;
          this.currentBrokerIndex++;
          this.updateStatus();
          this.scheduleMqttReconnect();
        }
      });
    } catch (err) {
      this.mqttConnected = false;
      this.mqttConnecting = false;
      this.currentBrokerIndex++;
      this.updateStatus();
      this.scheduleMqttReconnect();
    }
  }

  private scheduleMqttReconnect() {
    if (this.destroyed || this.mqttReconnectTimer) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    this.mqttReconnectTimer = setTimeout(() => {
      this.mqttReconnectTimer = null;
      this.connectMqtt();
    }, 3500);
  }

  private sendMqtt(state: ScoreState) {
    if (this.syncMode === 'local') return;
    const room = state.room || this.currentRoom || 'platnumz-live-match';
    const topic = this.getTopic(room);
    if (this.mqttConnected && this.mqttClient && this.mqttClient.isConnected()) {
      try {
        const wireState = { ...state, _senderId: this.clientId };
        const message = new Paho.Message(JSON.stringify(wireState));
        message.destinationName = topic;
        message.qos = 1;
        // Do NOT retain on default public room 'platnumz-live-match' to prevent global cross-session poisoning
        message.retained = room !== 'platnumz-live-match';
        this.mqttClient.send(message);
        this.updateStatus();
      } catch (err) {
        this.pendingMqttState = state;
      }
    } else {
      this.pendingMqttState = state;
    }
  }

  private sanitizeFirestorePayload(state: ScoreState, cleanChannel: string, uid: string): Record<string, any> {
    const payload: Record<string, any> = {
      ownerUid: trimStr(uid, 128),
      channelSlug: cleanChannel,
      name1: trimStr(state.name1 || 'PLAYER 1', 64, 'PLAYER 1') || 'PLAYER 1',
      name2: trimStr(state.name2 || 'PLAYER 2', 64, 'PLAYER 2') || 'PLAYER 2',
      nameBold1: state.nameBold1 !== false,
      nameBold2: state.nameBold2 !== false,
      flag1: trimStr(state.flag1 || '🇿🇼', 16, '🇿🇼'),
      flag2: trimStr(state.flag2 || '🇿🇼', 16, '🇿🇼'),
      score1: clampInt(state.score1, 0, 999, 0),
      score2: clampInt(state.score2, 0, 999, 0),
      br1: clampInt(state.br1, 0, 999, 0),
      br2: clampInt(state.br2, 0, 999, 0),
      appleRed1: clampInt(state.appleRed1, 0, 999, 0),
      appleGreen1: clampInt(state.appleGreen1, 0, 999, 0),
      appleRed2: clampInt(state.appleRed2, 0, 999, 0),
      appleGreen2: clampInt(state.appleGreen2, 0, 999, 0),
      raceTo: clampInt(state.raceTo, 1, 999, 5),
      matchFormat: (state.matchFormat === 'bestOf' || state.matchFormat === 'frames') ? state.matchFormat : 'race',
      matchType: trimStr(state.matchType || state.tournament || 'CHALLENGE MATCH', 80),
      tournament: trimStr(state.tournament || state.matchType || 'CHALLENGE MATCH', 80),
      stage: trimStr(state.stage || '', 60),
      showStage: Boolean(state.showStage),
      venue: trimStr(state.venue || '', 100),
      pot: trimStr(state.pot ?? '', 40),
      showPot: state.showPot !== false,
      brand: trimStr(state.brand || '', 80),
      room: trimStr(state.room || cleanChannel, 80),
      overlayPosition: state.overlayPosition === 'top' ? 'top' : 'bottom',
      overlayTheme: (state.overlayTheme === 'carbon' || state.overlayTheme === 'emerald' || state.overlayTheme === 'crimson') ? state.overlayTheme : 'royal',
      winnerBannerStyle: (state.winnerBannerStyle === 'compact' || state.winnerBannerStyle === 'off') ? state.winnerBannerStyle : 'popup',
      activeShooter: clampInt(state.activeShooter, 0, 2, 0),
      timeoutPlayer: clampInt(state.timeoutPlayer, 0, 3, 0),
      timeoutStartedAt: clampInt(state.timeoutStartedAt, 0, Number.MAX_SAFE_INTEGER, 0),
      timeoutDurationSec: clampInt(state.timeoutDurationSec, 0, 7200, 300),
      updatedAt: Number(state.updatedAt) > 1 ? Number(state.updatedAt) : Date.now()
    };

    if (state.avatar1) payload.avatar1 = trimStr(state.avatar1, 1000);
    if (state.avatar2) payload.avatar2 = trimStr(state.avatar2, 1000);

    return payload;
  }

  public flushFirestore() {
    if (this.firestoreTimer) {
      clearTimeout(this.firestoreTimer);
      this.firestoreTimer = null;
    }
    // Client-side Firestore writes are disabled when Google login is removed; server WS/HTTP/SSE & MQTT handle live sync
    this.pendingFirestoreWrite = null;
  }

  public flushHttp(useBeacon: boolean = false) {
    if (this.httpTimer) {
      clearTimeout(this.httpTimer);
      this.httpTimer = null;
    }
    if (!this.pendingHttpState) return;
    const { room, state } = this.pendingHttpState;
    this.pendingHttpState = null;
    const url = `/api/sync/${encodeURIComponent(room)}`;
    const bodyStr = JSON.stringify(state);

    if (useBeacon && !this.authToken && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      try {
        const blob = new Blob([bodyStr], { type: 'application/json' });
        if (navigator.sendBeacon(url, blob)) {
          return;
        }
      } catch (e) {}
    }

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.authToken) {
      headers['Authorization'] = `Bearer ${this.authToken}`;
    }

    fetch(url, {
      method: 'POST',
      headers,
      body: bodyStr,
      keepalive: true
    })
      .then(async (res) => {
        if (!res.ok) {
          if (res.status === 401 || res.status === 403) {
            try {
              const data = await res.json();
              if (data?.error) this.onSyncError?.(data.error);
            } catch {}
          }
        }
        this.updateStatus();
      })
      .catch(() => {
        this.updateStatus();
      });
  }

  public flushPending(useBeacon: boolean = false) {
    if (this.destroyed) return;
    this.flushHttp(useBeacon);
    this.flushFirestore();
    if (this.pendingWsState && this.ws && this.ws.readyState === WebSocket.OPEN) {
      const pending = this.pendingWsState;
      this.pendingWsState = null;
      try {
        this.ws.send(
          JSON.stringify({
            type: 'state',
            room: pending.room || this.currentRoom || 'platnumz-live-match',
            state: pending,
            ...(this.authToken ? { token: this.authToken } : {})
          })
        );
      } catch (e) {}
    }
  }

  private lastReconciledTs = 0;

  public reconcileStaleRemote(localState: ScoreState) {
    const localTs = Number(localState?.updatedAt) || 0;
    if (localTs <= 1 || localTs === this.lastReconciledTs) return;
    this.lastReconciledTs = localTs;
    this.publish(localState, true);
  }

  public publish(state: ScoreState, immediate: boolean = true) {
    if (!state) return;
    const room = (state.room || this.currentRoom || 'platnumz-live-match').trim().slice(0, 80) || 'platnumz-live-match';
    const nextTs = Number(state.updatedAt) > 1 ? Number(state.updatedAt) : this.getNextTimestamp(this.lastSeenTime);
    if (nextTs > this.lastSeenTime) {
      this.lastSeenTime = nextTs;
    }
    const payloadState: ScoreState = { ...state, room, updatedAt: nextTs };
    this.latestPublishedState = payloadState;

    // 1. LocalStorage & SessionStorage backup
    try {
      const serialized = JSON.stringify(payloadState);
      if (!this.isolatedRoom) {
        localStorage.setItem('platnumz-scoreboard-state', serialized);
        sessionStorage.setItem('platnumz-scoreboard-state', serialized);
      }
      localStorage.setItem(`platnumz_state_${room}`, serialized);
      sessionStorage.setItem(`platnumz_state_${room}`, serialized);
    } catch (e) {}

    // 2. Same-browser zero-latency BroadcastChannel
    try {
      if (this.broadcastChannel) {
        this.broadcastChannel.postMessage(payloadState);
      }
    } catch (e) {}

    // 3. Same-origin WebSocket (/ws)
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({
          type: 'state',
          room,
          state: payloadState,
          ...(this.authToken ? { token: this.authToken } : {})
        }));
      } catch (e) {
        this.pendingWsState = payloadState;
      }
    } else {
      this.pendingWsState = payloadState;
    }

    // 4. Cross-origin MQTT relay (skipped in 'local' mode)
    this.sendMqtt(payloadState);

    // 5. Express API HTTP POST (always flush right away when published)
    this.pendingHttpState = { room, state: payloadState };
    this.flushHttp(false);

    // Recompute aggregated transport status (do not get stuck on 'syncing')
    this.updateStatus();
  }

  public destroy() {
    this.destroyed = true;
    if (this.mqttReconnectTimer) clearTimeout(this.mqttReconnectTimer);
    if (this.wsReconnectTimer) clearTimeout(this.wsReconnectTimer);
    if (this.wsHeartbeatTimer) clearInterval(this.wsHeartbeatTimer);
    if (this.firestoreRetryTimer) clearTimeout(this.firestoreRetryTimer);
    if (this.primaryBrokerResetTimer) clearTimeout(this.primaryBrokerResetTimer);
    if (this.firestoreTimer) clearTimeout(this.firestoreTimer);
    if (this.httpTimer) clearTimeout(this.httpTimer);

    if (this.firestoreUnsub) {
      this.firestoreUnsub();
      this.firestoreUnsub = null;
    }
    if (this.authUnsub) {
      this.authUnsub();
      this.authUnsub = null;
    }

    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', this.handleStorageEvent);
      window.removeEventListener('online', this.handleNetworkRestore);
      window.removeEventListener('offline', this.handleNetworkOffline);
      window.removeEventListener('focus', this.handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
    if (this.broadcastChannel) {
      this.broadcastChannel.close();
      this.broadcastChannel = null;
    }
    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onerror = null;
        this.ws.onclose = null;
        if (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING) {
          this.ws.close();
        }
      } catch (e) {}
      this.ws = null;
    }
    if (this.mqttClient) {
      try {
        if (this.mqttClient.isConnected()) this.mqttClient.disconnect();
      } catch (e) {}
      this.mqttClient = null;
    }
  }
}
