import { create } from 'zustand';
import {
  type AuthUserInfo,
  authenticateWithApi,
  fetchAuthStatus,
  getConfiguredBackendUrl,
  logoutFromApi,
  setConfiguredBackendUrl,
} from '@/api/scheduleApi';

interface AuthStoreState {
  backendUrl: string;
  reachable: boolean;
  authRequired: boolean;
  authenticated: boolean;
  storageEngine: 'file' | 'sqlite' | null;
  user: AuthUserInfo | null;
  modalOpen: boolean;
  openModal: () => void;
  closeModal: () => void;
  refreshStatus: (overrideUrl?: string) => Promise<void>;
  applyBackendUrl: (rawUrl: string) => Promise<{ reachable: boolean; authRequired: boolean }>;
  authenticate: (mode: 'login' | 'register', username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

export const useAuthStore = create<AuthStoreState>((set, get) => ({
  backendUrl: getConfiguredBackendUrl(),
  reachable: false,
  authRequired: false,
  authenticated: false,
  storageEngine: null,
  user: null,
  modalOpen: false,

  openModal: () => set({ modalOpen: true }),
  closeModal: () => set({ modalOpen: false }),

  refreshStatus: async (overrideUrl) => {
    const target = overrideUrl !== undefined ? overrideUrl : get().backendUrl;
    const status = await fetchAuthStatus(target);
    set({
      reachable: status.reachable,
      authRequired: status.authRequired,
      authenticated: status.authenticated,
      storageEngine: status.storageEngine,
      user: status.user,
    });
  },

  applyBackendUrl: async (rawUrl) => {
    const normalized = setConfiguredBackendUrl(rawUrl);
    const status = await fetchAuthStatus(normalized);
    set({
      backendUrl: normalized,
      reachable: status.reachable,
      authRequired: status.authRequired,
      authenticated: status.authenticated,
      storageEngine: status.storageEngine,
      user: status.user,
    });
    return { reachable: status.reachable, authRequired: status.authRequired };
  },

  authenticate: async (mode, username, password) => {
    const baseUrl = get().backendUrl;
    const session = await authenticateWithApi(mode, { username, password, baseUrl });
    set({
      reachable: true,
      authRequired: true,
      authenticated: true,
      storageEngine: 'sqlite',
      user: session.user,
    });
  },

  logout: async () => {
    const baseUrl = get().backendUrl;
    await logoutFromApi(baseUrl);
    set({
      authenticated: false,
      user: null,
    });
  },
}));
