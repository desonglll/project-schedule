import { CheckCircle2, Cloud, LogOut, Server, Terminal, User, X } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '@/i18n/useI18n';
import { useAuthStore } from '@/store/useAuthStore';

interface AuthModalProps {
  onSynced: () => Promise<void>;
  onSignedOut: () => void;
  onNotify: (message: string, tone?: 'default' | 'success' | 'warning') => void;
  onClose: () => void;
}

export function AuthModal({ onSynced, onSignedOut, onNotify, onClose }: AuthModalProps) {
  const { t } = useI18n();
  const backendUrl = useAuthStore((s) => s.backendUrl);
  const reachable = useAuthStore((s) => s.reachable);
  const authRequired = useAuthStore((s) => s.authRequired);
  const authenticated = useAuthStore((s) => s.authenticated);
  const user = useAuthStore((s) => s.user);
  const applyBackendUrl = useAuthStore((s) => s.applyBackendUrl);
  const authenticate = useAuthStore((s) => s.authenticate);
  const logout = useAuthStore((s) => s.logout);

  const [urlDraft, setUrlDraft] = useState(backendUrl);
  const [checkingUrl, setCheckingUrl] = useState(false);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const effectiveOrigin =
    backendUrl ||
    (typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:3456');

  const handleApplyUrl = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setCheckingUrl(true);
    try {
      const res = await applyBackendUrl(urlDraft);
      if (res.reachable && !res.authRequired) {
        await onSynced();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t.auth.backendUnreachable);
    } finally {
      setCheckingUrl(false);
    }
  };

  const handleAuthSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await authenticate(mode, username, password);
      await onSynced();
      const signedUser = useAuthStore.getState().user?.username ?? username.trim();
      onNotify(
        mode === 'register' ? t.auth.registeredToast(signedUser) : t.auth.loggedInToast(signedUser),
        'success',
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    onSignedOut();
    onNotify(t.auth.loggedOutToast, 'default');
    onClose();
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <button
        type="button"
        aria-label={t.auth.closeAria}
        onClick={onClose}
        className="animate-scrim-enter fixed inset-0 bg-black/45 backdrop-blur-[2px]"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t.auth.modalTitle}
        className="animate-sheet-enter relative z-10 flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-[20px] border border-line bg-surface shadow-[var(--shadow-floating)] sm:max-w-[440px] sm:rounded-[var(--radius-card)]"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div className="flex items-center gap-2">
            <Cloud className="h-4 w-4 text-ink-secondary" />
            <h2 className="text-[var(--text-body)] font-semibold text-ink-primary">
              {t.auth.modalTitle}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.auth.closeAria}
            className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-control)] text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {/* Backend URL selector */}
          <form onSubmit={(e) => void handleApplyUrl(e)} className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="backend-url-input"
                className="flex items-center gap-1.5 text-[var(--text-micro)] font-medium text-ink-secondary"
              >
                <Server className="h-3 w-3" />
                <span>{t.auth.backendLabel}</span>
              </label>
              {urlDraft && (
                <button
                  type="button"
                  onClick={() => {
                    setUrlDraft('');
                    void applyBackendUrl('').then((res) => {
                      if (res.reachable && !res.authRequired) {
                        void onSynced();
                      }
                    });
                  }}
                  className="text-[11px] text-ink-muted underline-offset-2 hover:text-ink-primary hover:underline"
                >
                  {t.auth.backendSameOrigin}
                </button>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <input
                id="backend-url-input"
                type="text"
                value={urlDraft}
                onChange={(event) => setUrlDraft(event.target.value)}
                placeholder={t.auth.backendPlaceholder}
                className="h-8 flex-1 rounded-[var(--radius-control)] border border-line bg-surface-subtle px-2.5 font-mono text-[12px] text-ink-primary placeholder:text-ink-muted/70 focus:border-line-strong focus:outline-none"
              />
              <button
                type="submit"
                disabled={checkingUrl}
                className="inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-[var(--radius-control)] border border-line bg-surface px-3 text-[var(--text-micro)] font-medium text-ink-primary transition-colors hover:border-line-strong hover:bg-surface-hover disabled:opacity-50"
              >
                {checkingUrl ? t.auth.backendChecking : t.auth.backendApply}
              </button>
            </div>
            <p className="text-[11px] text-ink-muted">
              {reachable
                ? authRequired
                  ? t.auth.backendConnectedAuth
                  : t.auth.backendConnectedNoAuth
                : t.auth.backendUnreachable}
            </p>
          </form>

          {/* Signed-in view */}
          {authRequired && authenticated && user && (
            <div className="space-y-3 rounded-[var(--radius-control)] border border-line bg-canvas/55 p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-done-fg" />
                  <span className="truncate text-[var(--text-caption)] font-medium text-ink-primary">
                    {t.auth.signedInAs(user.username)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-control)] border border-line bg-surface px-2.5 text-[var(--text-micro)] text-ink-secondary transition-colors hover:border-overdue-fg/40 hover:text-overdue-fg"
                >
                  <LogOut className="h-3 w-3" />
                  <span>{t.auth.logout}</span>
                </button>
              </div>
              <div className="space-y-1 border-t border-line/70 pt-2">
                <div className="flex items-center gap-1 text-[11px] text-ink-muted">
                  <Terminal className="h-3 w-3" />
                  <span>{t.auth.cliTip}</span>
                </div>
                <code className="block break-all rounded bg-surface px-2 py-1 font-mono text-[11px] text-ink-secondary">
                  sch login --url {effectiveOrigin} --default
                </code>
              </div>
            </div>
          )}

          {/* Login / Register form */}
          {authRequired && !authenticated && (
            <form onSubmit={(e) => void handleAuthSubmit(e)} className="space-y-3">
              <fieldset className="grid grid-cols-2 gap-1 rounded-[var(--radius-control)] border border-line bg-surface-subtle p-0.5">
                <legend className="sr-only">{t.auth.modalTitle}</legend>
                <button
                  type="button"
                  aria-pressed={mode === 'login'}
                  onClick={() => {
                    setMode('login');
                    setError(null);
                  }}
                  className={`h-7 rounded-[6px] text-[var(--text-micro)] font-medium transition-colors ${
                    mode === 'login'
                      ? 'bg-surface text-ink-primary shadow-[var(--shadow-card)]'
                      : 'text-ink-muted hover:text-ink-primary'
                  }`}
                >
                  {t.auth.tabLogin}
                </button>
                <button
                  type="button"
                  aria-pressed={mode === 'register'}
                  onClick={() => {
                    setMode('register');
                    setError(null);
                  }}
                  className={`h-7 rounded-[6px] text-[var(--text-micro)] font-medium transition-colors ${
                    mode === 'register'
                      ? 'bg-surface text-ink-primary shadow-[var(--shadow-card)]'
                      : 'text-ink-muted hover:text-ink-primary'
                  }`}
                >
                  {t.auth.tabRegister}
                </button>
              </fieldset>

              <div className="space-y-2">
                <div>
                  <label
                    htmlFor="auth-username-input"
                    className="mb-1 block text-[var(--text-micro)] text-ink-secondary"
                  >
                    {t.auth.usernameLabel}
                  </label>
                  <div className="relative">
                    <User className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-ink-muted" />
                    <input
                      id="auth-username-input"
                      type="text"
                      value={username}
                      onChange={(event) => setUsername(event.target.value)}
                      placeholder={t.auth.usernamePlaceholder}
                      autoComplete="username"
                      required
                      className="h-9 w-full rounded-[var(--radius-control)] border border-line bg-surface-subtle pl-8 pr-2.5 text-[var(--text-caption)] text-ink-primary placeholder:text-ink-muted/70 focus:border-line-strong focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="auth-password-input"
                    className="mb-1 block text-[var(--text-micro)] text-ink-secondary"
                  >
                    {t.auth.passwordLabel}
                  </label>
                  <input
                    id="auth-password-input"
                    type="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder={t.auth.passwordPlaceholder}
                    autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                    minLength={6}
                    required
                    className="h-9 w-full rounded-[var(--radius-control)] border border-line bg-surface-subtle px-2.5 text-[var(--text-caption)] text-ink-primary placeholder:text-ink-muted/70 focus:border-line-strong focus:outline-none"
                  />
                </div>
              </div>

              {error && (
                <p className="rounded-[var(--radius-control)] bg-overdue-bg px-2.5 py-1.5 text-[var(--text-micro)] text-overdue-fg">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting || !username.trim() || password.length < 6}
                className="inline-flex h-9 w-full items-center justify-center rounded-[var(--radius-control)] bg-accent px-4 text-[var(--text-caption)] font-medium text-accent-fg transition-colors hover:bg-accent-hover disabled:opacity-45"
              >
                {submitting
                  ? t.auth.submitting
                  : mode === 'register'
                    ? t.auth.submitRegister
                    : t.auth.submitLogin}
              </button>
            </form>
          )}

          {error && (!authRequired || authenticated) && (
            <p className="rounded-[var(--radius-control)] bg-overdue-bg px-2.5 py-1.5 text-[var(--text-micro)] text-overdue-fg">
              {error}
            </p>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
