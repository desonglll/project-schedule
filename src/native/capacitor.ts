import { App as CapApp } from '@capacitor/app';
import { Clipboard } from '@capacitor/clipboard';
import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { Share } from '@capacitor/share';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';

/** Default cloud sync endpoint pre-configured for the native iOS / Android apps. */
export const DEFAULT_NATIVE_BACKEND_URL = 'https://todo.sd-machine.online';

export type HapticKind = 'light' | 'medium' | 'success' | 'selection';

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

export function triggerHaptic(kind: HapticKind = 'light'): void {
  if (isNativeApp()) {
    void (async () => {
      try {
        if (kind === 'selection') {
          await Haptics.selectionChanged();
        } else if (kind === 'success') {
          await Haptics.notification({ type: NotificationType.Success });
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
      navigator.vibrate(kind === 'medium' ? 14 : 8);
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
 * Initializes native lifecycle listeners (foreground sync, Android hardware back button,
 * and splash screen fade-out). Returns a cleanup callback for React useEffect.
 */
export function initNativeAppBridge(handlers: {
  onResume?: () => void;
  onBackButton?: () => boolean;
}): () => void {
  if (!isNativeApp()) {
    return () => {};
  }

  void SplashScreen.hide().catch(() => {});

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

  return () => {
    for (const handlePromise of listeners) {
      void handlePromise.then((handle) => handle.remove()).catch(() => {});
    }
  };
}
