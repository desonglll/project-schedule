import { ActionSheet, ActionSheetButtonStyle } from '@capacitor/action-sheet';
import { App as CapApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Clipboard } from '@capacitor/clipboard';
import { Capacitor } from '@capacitor/core';
import { Dialog } from '@capacitor/dialog';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { Keyboard } from '@capacitor/keyboard';
import { Share } from '@capacitor/share';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';

/** Default cloud sync endpoint pre-configured for the native iOS / Android apps. */
export const DEFAULT_NATIVE_BACKEND_URL = 'https://todo.sd-machine.online';

export type HapticKind = 'light' | 'medium' | 'success' | 'warning' | 'selection';

export interface NativeActionSheetOption {
  title: string;
  style?: 'default' | 'destructive' | 'cancel';
}

export type NativeChromeAction =
  | { type: 'set-view'; payload?: 'schedule' | 'grouped' | 'board' }
  | { type: 'quick-add' }
  | {
      type: 'create-task';
      payload?: {
        title?: string;
        deadline?: string;
        status?: 'todo' | 'in_progress' | 'in_review' | 'blocked';
        jumpToFront?: boolean;
        project?: string;
        workItem?: string;
        details?: string;
        plan?: string;
      };
    }
  | { type: 'set-search'; payload?: string }
  | { type: 'set-project'; payload?: string }
  | { type: 'set-filter'; payload?: 'all' | 'active' | 'done' }
  | { type: 'toggle-selection' }
  | {
      type: 'quick-share';
      payload?: 'today_done' | 'today_active' | 'schedule_active' | 'schedule_done' | 'open_modal';
    }
  | { type: 'open-sync' }
  | { type: 'open-auth' }
  | { type: 'toggle-theme' }
  | { type: 'set-theme'; payload?: 'notion' | 'apple' | 'github' | 'google' }
  | { type: 'set-locale'; payload?: 'zh-CN' | 'en' | 'ja' }
  | { type: 'copy-markdown' }
  | { type: 'export-markdown' }
  | { type: 'import-markdown' }
  | { type: 'reset-starter' }
  | { type: 'bulk-select-all' }
  | { type: 'bulk-clear' }
  | { type: 'bulk-status'; payload?: 'todo' | 'in_progress' | 'in_review' | 'blocked' | 'done' }
  | { type: 'bulk-move-project'; payload?: string }
  | {
      type: 'bulk-copy';
      payload?: 'plain-l1' | 'plain-l12' | 'md-l1' | 'md-l12' | 'rich-plain' | 'markdown';
    }
  | { type: 'bulk-duplicate' }
  | { type: 'bulk-share' }
  | { type: 'bulk-delete' }
  | { type: 'bulk-exit' }
  | {
      type: 'detail-save-task';
      payload?: {
        id?: string;
        title?: string;
        status?: 'todo' | 'in_progress' | 'in_review' | 'blocked' | 'done';
        deadline?: string;
        isQueued?: boolean;
        project?: string;
        workItem?: string;
        details?: string;
        plan?: string;
      };
    }
  | { type: 'detail-toggle-subtask'; payload?: string }
  | { type: 'detail-add-subtask'; payload?: { parentId?: string; title?: string } }
  | { type: 'detail-delete-subtask'; payload?: string }
  | { type: 'detail-share-task'; payload?: string }
  | { type: 'detail-delete-task'; payload?: string }
  | { type: 'detail-pick-photo'; payload?: string }
  | {
      type: 'detail-attach-photo-data';
      payload?: { taskId?: string; name?: string; mimeType?: string; base64?: string };
    }
  | { type: 'detail-delete-attachment'; payload?: { taskId?: string; attachmentId?: string } }
  | { type: 'detail-closed' }
  | { type: 'pull-refresh' }
  | { type: 'open-task-detail'; payload?: string }
  | { type: 'task-toggle'; payload?: string }
  | { type: 'task-toggle-select'; payload?: string }
  | { type: 'task-start-multiselect'; payload?: string }
  | { type: 'task-jump-queue'; payload?: string }
  | { type: 'task-release-queue'; payload?: string }
  | { type: 'task-move-queue'; payload?: { id?: string; delta?: -1 | 1 } }
  | {
      type: 'task-set-status';
      payload?: {
        id?: string;
        status?: 'todo' | 'in_progress' | 'in_review' | 'blocked' | 'done';
      };
    }
  | {
      type: 'task-copy';
      payload?: {
        id?: string;
        format?: 'plain-l1' | 'plain-l12' | 'md-l1' | 'md-l12' | 'rich-plain' | 'markdown';
      };
    }
  | { type: 'clear-completed'; payload?: { taskIds?: string[] } }
  | { type: 'native-reset-starter' }
  | { type: 'native-export-markdown' }
  | { type: 'toast-undo' }
  | { type: 'toast-dismiss' }
  | {
      type: 'native-auth-success';
      payload?: { baseUrl?: string; token?: string; username?: string };
    }
  | { type: 'native-auth-logout' }
  | { type: 'native-import-markdown'; payload?: { content?: string; mode?: 'append' | 'replace' } }
  | { type: 'native-share-closed' };

export interface NativeToastSnapshot {
  id: number;
  message: string;
  tone: 'default' | 'success' | 'warning';
  canUndo: boolean;
}

export interface NativeShareExportSnapshot {
  id: string;
  title: string;
  plainText: string;
  markdown: string;
  taskCount: number;
}

export interface NativeAttachmentSnapshot {
  id: string;
  name: string;
  mimeType: string;
  url: string;
}

export interface NativeTaskItemSnapshot {
  id: string;
  title: string;
  status: string;
  deadline: string;
  deadlineLabel: string;
  deadlineTone: 'overdue' | 'today' | 'soon' | 'normal';
  queueOrder: number | null;
  project: string;
  workItem: string;
  hasDetails: boolean;
  hasPlan: boolean;
  subtaskDone: number;
  subtaskTotal: number;
  attachmentCount: number;
  completed: boolean;
}

export interface NativeTaskDetailSnapshot {
  id: string;
  title: string;
  status: string;
  deadline: string;
  isQueued: boolean;
  project: string;
  workItem: string;
  details: string;
  plan: string;
  subtasks: Array<{ id: string; title: string; completed: boolean }>;
  attachments: NativeAttachmentSnapshot[];
}

export interface NativeChromeState {
  title: string;
  viewMode: 'schedule' | 'grouped' | 'board';
  resolvedMode: 'light' | 'dark';
  theme: 'notion' | 'apple' | 'github' | 'google';
  locale: 'zh-CN' | 'en' | 'ja';
  canvasHex: string;
  dateText: string;
  progressDone: number;
  progressTotal: number;
  projects: Array<{ name: string; activeCount: number; totalCount: number }>;
  unassignedCount: number;
  selectedProject: string | null;
  milestonesByProject: Record<string, string[]>;
  allMilestones: string[];
  filter: string;
  filterCounts: { all: number; active: number; done: number };
  searchQuery: string;
  selectionMode: boolean;
  selectedCount: number;
  totalVisibleCount: number;
  selectedTaskIds: string[];
  visibleTasks: NativeTaskItemSnapshot[];
  completedTasks: NativeTaskItemSnapshot[];
  hasActiveWebModal: boolean;
  backendBaseUrl: string;
  lastSavedText: string;
  activeSharePayload: NativeShareExportSnapshot | null;
  activeTaskDetail: NativeTaskDetailSnapshot | null;
  toast: NativeToastSnapshot | null;
  isSyncing: boolean;
  pendingCount: number;
  liveConnected: boolean;
  showAuthButton: boolean;
  authenticated: boolean;
  username: string | null;
  labels: {
    schedule: string;
    grouped: string;
    board: string;
    quickAdd: string;
    sync: string;
    account: string;
    signIn: string;
    themeMenu: string;
    languageMenu: string;
    switchThemeMode: string;
    copyMarkdown: string;
    exportMarkdown: string;
    importMarkdown: string;
    resetStarter: string;
    searchPrompt: string;
    allProjects: string;
    unassigned: string;
    filterAll: string;
    filterActive: string;
    filterDone: string;
    multiSelect: string;
    exitMultiSelect: string;
    quickShare: string;
    themes: {
      notion: string;
      apple: string;
      github: string;
      google: string;
    };
  };
}

interface WebKitMessageHandler {
  postMessage: (message: unknown) => void;
}

interface WindowWithWebKit extends Window {
  webkit?: {
    messageHandlers?: {
      nativeChrome?: WebKitMessageHandler;
    };
  };
}

/**
 * Pushes live app chrome state to the native SwiftUI iOS 26 Liquid Glass shell.
 */
export function syncNativeChromeState(state: NativeChromeState): void {
  if (!isIosNativeApp() || typeof window === 'undefined') {
    return;
  }
  try {
    (window as WindowWithWebKit).webkit?.messageHandlers?.nativeChrome?.postMessage(state);
  } catch {
    // Ignore when bridge handler is unavailable
  }
}

/**
 * Subscribes to native SwiftUI toolbar / Liquid Glass bottom tab actions.
 */
export function subscribeNativeChromeActions(
  handler: (action: NativeChromeAction) => void,
): () => void {
  if (!isIosNativeApp() || typeof window === 'undefined') {
    return () => {};
  }
  const listener = (event: Event) => {
    const customEvent = event as CustomEvent<NativeChromeAction>;
    if (customEvent.detail && typeof customEvent.detail.type === 'string') {
      handler(customEvent.detail);
    }
  };
  window.addEventListener('capacitor:native-action', listener);
  return () => {
    window.removeEventListener('capacitor:native-action', listener);
  };
}

export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function getNativePlatform(): 'ios' | 'android' | 'web' {
  try {
    const platform = Capacitor.getPlatform();
    if (platform === 'ios' || platform === 'android') {
      return platform;
    }
  } catch {
    // Ignore outside browser/native runtime
  }
  return 'web';
}

export function isIosNativeApp(): boolean {
  return isNativeApp() && getNativePlatform() === 'ios';
}

export function triggerHaptic(kind: HapticKind = 'light'): void {
  if (isNativeApp()) {
    void (async () => {
      try {
        if (kind === 'selection') {
          await Haptics.selectionChanged();
        } else if (kind === 'success') {
          await Haptics.notification({ type: NotificationType.Success });
        } else if (kind === 'warning') {
          await Haptics.notification({ type: NotificationType.Warning });
        } else if (kind === 'medium') {
          await Haptics.impact({ style: ImpactStyle.Medium });
        } else {
          await Haptics.impact({ style: ImpactStyle.Light });
        }
      } catch {
        // Ignore haptics errors on simulators/devices without Taptic Engine
      }
    })();
    return;
  }

  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(kind === 'medium' || kind === 'warning' ? 14 : 8);
    }
  } catch {
    // Ignore browsers that block vibrate
  }
}

export function syncNativeStatusBar(resolvedMode: 'light' | 'dark', backgroundHex?: string): void {
  if (!isNativeApp()) {
    return;
  }
  void (async () => {
    try {
      // Style.Dark = light-colored icons for dark backgrounds; Style.Light = dark icons for light backgrounds.
      await StatusBar.setStyle({
        style: resolvedMode === 'dark' ? Style.Dark : Style.Light,
      });
      if (
        getNativePlatform() === 'android' &&
        backgroundHex &&
        /^#[0-9a-fA-F]{6}$/.test(backgroundHex)
      ) {
        await StatusBar.setBackgroundColor({ color: backgroundHex });
      }
    } catch {
      // Ignore if status bar plugin is unavailable
    }
  })();
}

export async function writeNativeClipboard(text: string): Promise<boolean> {
  if (!isNativeApp()) {
    return false;
  }
  try {
    await Clipboard.write({ string: text });
    return true;
  } catch {
    return false;
  }
}

export async function openNativeShareSheet(options: {
  title?: string;
  text?: string;
  url?: string;
  dialogTitle?: string;
}): Promise<boolean> {
  if (isNativeApp()) {
    try {
      await Share.share({
        title: options.title,
        text: options.text,
        url: options.url,
        dialogTitle: options.dialogTitle ?? options.title,
      });
      return true;
    } catch {
      return false;
    }
  }

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title: options.title,
        text: options.text,
        url: options.url,
      });
      return true;
    } catch {
      return false;
    }
  }

  return false;
}

export function canUseNativeShareSheet(): boolean {
  if (isNativeApp()) {
    return true;
  }
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}

/**
 * Displays a native iOS UIAlertController(.actionSheet) (or Android sheet) on native platforms.
 * Returns the tapped button index, or null if dismissed / unavailable.
 */
export async function showNativeActionSheet(params: {
  title?: string;
  message?: string;
  options: readonly NativeActionSheetOption[];
}): Promise<number | null> {
  if (!isNativeApp() || params.options.length === 0) {
    return null;
  }
  try {
    const result = await ActionSheet.showActions({
      title: params.title,
      message: params.message,
      options: params.options.map((opt) => ({
        title: opt.title,
        style:
          opt.style === 'destructive'
            ? ActionSheetButtonStyle.Destructive
            : opt.style === 'cancel'
              ? ActionSheetButtonStyle.Cancel
              : ActionSheetButtonStyle.Default,
      })),
    });
    return typeof result.index === 'number' ? result.index : null;
  } catch {
    return null;
  }
}

/**
 * Displays a native iOS UIAlertController(.alert) confirmation dialog.
 */
export async function showNativeConfirm(params: {
  title: string;
  message: string;
  okButtonTitle?: string;
  cancelButtonTitle?: string;
}): Promise<boolean> {
  if (!isNativeApp()) {
    return false;
  }
  try {
    const { value } = await Dialog.confirm({
      title: params.title,
      message: params.message,
      okButtonTitle: params.okButtonTitle,
      cancelButtonTitle: params.cancelButtonTitle,
    });
    return Boolean(value);
  } catch {
    return false;
  }
}

/**
 * Opens an external URL inside native SFSafariViewController (iOS) / Chrome Custom Tabs (Android).
 */
export async function openNativeBrowser(url: string): Promise<boolean> {
  if (!/^https?:\/\//i.test(url)) {
    return false;
  }
  if (isNativeApp()) {
    try {
      await Browser.open({
        url,
        presentationStyle: 'popover',
      });
      return true;
    } catch {
      return false;
    }
  }
  if (typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener,noreferrer');
    return true;
  }
  return false;
}

/**
 * Opens the native iOS Camera / Photo Library prompt and returns a standard File object
 * ready for our attachment upload pipeline. Returns null if cancelled or unavailable.
 */
export async function pickNativePhotoAsFile(labels?: {
  promptLabelHeader?: string;
  promptLabelPhoto?: string;
  promptLabelPicture?: string;
  promptLabelCancel?: string;
}): Promise<File | null> {
  if (!isNativeApp()) {
    return null;
  }
  try {
    const photo = await Camera.getPhoto({
      source: CameraSource.Prompt,
      resultType: CameraResultType.Base64,
      quality: 88,
      allowEditing: false,
      correctOrientation: true,
      promptLabelHeader: labels?.promptLabelHeader ?? '选择图片',
      promptLabelPhoto: labels?.promptLabelPhoto ?? '从相册选择',
      promptLabelPicture: labels?.promptLabelPicture ?? '拍照',
      promptLabelCancel: labels?.promptLabelCancel ?? '取消',
    });
    if (!photo.base64String) {
      return null;
    }
    const format = (photo.format || 'jpeg').toLowerCase();
    const mimeType =
      format === 'png' ? 'image/png' : format === 'webp' ? 'image/webp' : 'image/jpeg';
    const binary = window.atob(photo.base64String);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const ext = format === 'jpeg' ? 'jpg' : format;
    const fileName = `photo-${Date.now()}.${ext}`;
    return new File([bytes], fileName, { type: mimeType });
  } catch {
    // User cancelled camera/photo picker or denied permission
    return null;
  }
}

/**
 * Initializes native lifecycle listeners (foreground sync, iOS pull-to-refresh,
 * iOS keyboard accessory bar, Android hardware back button, and splash fade-out).
 */
export function initNativeAppBridge(handlers: {
  onResume?: () => void;
  onPullToRefresh?: () => void;
  onBackButton?: () => boolean;
}): () => void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.platform = getNativePlatform();
  }

  if (!isNativeApp()) {
    return () => {};
  }

  void SplashScreen.hide().catch(() => {});

  if (isIosNativeApp()) {
    void Keyboard.setAccessoryBarVisible({ isVisible: true }).catch(() => {});
  }

  const listeners: Array<Promise<{ remove: () => Promise<void> }>> = [];

  if (handlers.onResume) {
    const onResume = handlers.onResume;
    listeners.push(
      CapApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) {
          onResume();
        }
      }),
    );
  }

  if (handlers.onBackButton) {
    const onBackButton = handlers.onBackButton;
    listeners.push(
      CapApp.addListener('backButton', ({ canGoBack }) => {
        const consumed = onBackButton();
        if (consumed) {
          return;
        }
        if (canGoBack) {
          window.history.back();
        } else {
          void CapApp.minimizeApp().catch(() => {
            void CapApp.exitApp();
          });
        }
      }),
    );
  }

  const handlePullRefresh = () => {
    handlers.onPullToRefresh?.();
  };
  if (typeof window !== 'undefined' && handlers.onPullToRefresh) {
    window.addEventListener('capacitor:pull-to-refresh', handlePullRefresh);
  }

  return () => {
    if (typeof window !== 'undefined' && handlers.onPullToRefresh) {
      window.removeEventListener('capacitor:pull-to-refresh', handlePullRefresh);
    }
    for (const handlePromise of listeners) {
      void handlePromise.then((handle) => handle.remove()).catch(() => {});
    }
  };
}
