import { useEffect } from 'react';
import { connectScheduleEventStream, fetchRemoteChanges } from '@/api/scheduleApi';
import { STORAGE_KEY } from '@/storage/taskStorage';
import { useAuthStore } from '@/store/useAuthStore';
import {
  MILESTONE_SKILLS_STORAGE_KEY,
  useMilestoneSkillStore,
} from '@/store/useMilestoneSkillStore';
import { useTaskStore } from '@/store/useTaskStore';

interface UseRealtimeSyncOptions {
  enabled: boolean;
  /** Changing this key (e.g. backendUrl or auth user) restarts the live connection. */
  connectionKey: string;
}

const FALLBACK_POLL_MS = 3_000;
const LEGACY_POLL_MS = 5_000;
const CONNECTED_SAFETY_POLL_MS = 60_000;
const CHANGE_DEBOUNCE_MS = 100;

export function useRealtimeSync({ enabled, connectionKey }: UseRealtimeSyncOptions): void {
  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) {
        useTaskStore.getState().reloadFromLocalStorage();
      } else if (event.key === MILESTONE_SKILLS_STORAGE_KEY) {
        useMilestoneSkillStore.getState().reloadFromLocalStorage();
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  useEffect(() => {
    if (!enabled) {
      useTaskStore.getState().setLiveConnected(false);
      return;
    }
    // Reference connectionKey so effect cleanly restarts when backend/auth identity changes
    void connectionKey;

    let disposed = false;
    let sseSupported = true;
    let changesSupported = true;
    let unauthorized = false;
    let pollInFlight = false;
    let isConnected = false;
    let retryDelayMs = 1_000;
    let activeController: AbortController | null = null;
    let reconnectTimer: number | null = null;
    let wakeReconnect: (() => void) | null = null;
    let debounceTimer: number | null = null;
    let lastCheckedIso = new Date().toISOString();

    const setConnected = (next: boolean) => {
      isConnected = next;
      useTaskStore.getState().setLiveConnected(next);
    };

    const scheduleHydrate = () => {
      if (disposed) return;
      if (debounceTimer !== null) {
        window.clearTimeout(debounceTimer);
      }
      debounceTimer = window.setTimeout(() => {
        debounceTimer = null;
        if (!disposed) {
          void useTaskStore.getState().hydrateFromApi();
        }
      }, CHANGE_DEBOUNCE_MS);
    };

    const runSseLoop = async () => {
      while (!disposed && sseSupported) {
        activeController = new AbortController();
        const result = await connectScheduleEventStream({
          signal: activeController.signal,
          onConnected: (seq) => {
            retryDelayMs = 1_000;
            setConnected(true);
            const currentSeq = useTaskStore.getState().lastServerSeq;
            if (seq !== null && (currentSeq === null || seq > currentSeq)) {
              scheduleHydrate();
            }
          },
          onTasksChanged: (event) => {
            if (event.source === 'milestone_skills') {
              void useMilestoneSkillStore.getState().hydrateFromApi();
              return;
            }
            const currentSeq = useTaskStore.getState().lastServerSeq;
            if (event.seq !== null && currentSeq !== null && event.seq <= currentSeq) {
              return;
            }
            scheduleHydrate();
          },
        });

        activeController = null;
        setConnected(false);

        if (disposed) {
          return;
        }
        if (result === 'unsupported') {
          sseSupported = false;
          return;
        }
        if (result === 'unauthorized') {
          unauthorized = true;
          void useAuthStore.getState().refreshStatus();
          return;
        }

        const waitMs = retryDelayMs;
        retryDelayMs = Math.min(retryDelayMs * 2, 15_000);
        await new Promise<void>((resolve) => {
          const finish = () => {
            if (reconnectTimer !== null) {
              window.clearTimeout(reconnectTimer);
              reconnectTimer = null;
            }
            wakeReconnect = null;
            resolve();
          };
          wakeReconnect = finish;
          reconnectTimer = window.setTimeout(finish, waitMs);
        });
      }
    };

    const pollChangesOnce = async () => {
      if (disposed || unauthorized || pollInFlight || document.visibilityState !== 'visible') {
        return;
      }
      const store = useTaskStore.getState();
      if (!store.autoSync || store.isSyncing) {
        return;
      }
      if (!changesSupported) {
        void store.hydrateFromApi();
        return;
      }
      pollInFlight = true;
      try {
        const cursor = store.lastServerSeq !== null ? store.lastServerSeq : lastCheckedIso;
        const changes = await fetchRemoteChanges(cursor);
        if (disposed || unauthorized || !changes) {
          return;
        }
        if (!changes.supported) {
          changesSupported = false;
          void useTaskStore.getState().hydrateFromApi();
          return;
        }
        lastCheckedIso = changes.checkedAt;
        const latestStore = useTaskStore.getState();
        if (changes.hasChanges) {
          scheduleHydrate();
        } else if (changes.latestSeq !== null && latestStore.lastServerSeq === null) {
          useTaskStore.setState({ lastServerSeq: changes.latestSeq });
        }
      } finally {
        pollInFlight = false;
      }
    };

    void runSseLoop();

    let lastFallbackRun = 0;
    let lastConnectedSafetyRun = Date.now();
    const pollTimer = window.setInterval(() => {
      if (disposed || unauthorized || document.visibilityState !== 'visible') {
        return;
      }
      const nowMs = Date.now();
      if (isConnected) {
        if (nowMs - lastConnectedSafetyRun >= CONNECTED_SAFETY_POLL_MS) {
          lastConnectedSafetyRun = nowMs;
          void pollChangesOnce();
        }
        return;
      }
      const minInterval = changesSupported ? FALLBACK_POLL_MS : LEGACY_POLL_MS;
      if (nowMs - lastFallbackRun >= minInterval) {
        lastFallbackRun = nowMs;
        void pollChangesOnce();
      }
    }, 1_000);

    const wakeAndSync = () => {
      if (disposed || document.visibilityState !== 'visible') {
        return;
      }
      void useTaskStore.getState().hydrateFromApi();
      // If SSE was sleeping on backoff, wake the single loop immediately
      if (sseSupported && !isConnected && wakeReconnect) {
        retryDelayMs = 1_000;
        wakeReconnect();
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        wakeAndSync();
      }
    };

    window.addEventListener('online', wakeAndSync);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      disposed = true;
      setConnected(false);
      if (activeController) {
        activeController.abort();
        activeController = null;
      }
      if (wakeReconnect) {
        wakeReconnect();
      } else if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (debounceTimer !== null) {
        window.clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      window.clearInterval(pollTimer);
      window.removeEventListener('online', wakeAndSync);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [enabled, connectionKey]);
}
