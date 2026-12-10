import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  Image as ImageIcon,
  Link2,
  MessageSquareText,
  Share2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { createRemoteShare } from '@/api/scheduleApi';
import {
  formatShareCleanMarkdown,
  formatSharePlainText,
  formatShareTitlesOnly,
  type ShareSnapshotPayload,
} from '@/domain/shareFormat';
import { useI18n } from '@/i18n/useI18n';
import {
  canUseNativeShareSheet,
  isIosNativeApp,
  openNativeBrowser,
  openNativeShareSheet,
} from '@/native/capacitor';
import { useShareModalStore } from '@/store/useShareModalStore';
import { useTaskStore } from '@/store/useTaskStore';
import { copyTextToClipboard } from '@/utils/clipboard';
import {
  copyShareCardPng,
  downloadShareCardPng,
  renderShareCardCanvas,
} from '@/utils/shareCardCanvas';

type ShareTab = 'text' | 'image' | 'link' | 'markdown';

export function ShareExportModal() {
  const { t, locale } = useI18n();
  const open = useShareModalStore((state) => state.open);
  const payload = useShareModalStore((state) => state.payload);
  const closeShare = useShareModalStore((state) => state.closeShare);
  const syncMode = useTaskStore((state) => state.syncMode);
  const showNotice = useTaskStore((state) => state.showNotice);

  const [tab, setTab] = useState<ShareTab>('text');
  const [titleDraft, setTitleDraft] = useState('');
  const [titlesOnly, setTitlesOnly] = useState(false);
  const [includeSubtasks, setIncludeSubtasks] = useState(true);
  const [includeDetails, setIncludeDetails] = useState(true);
  const [includeSkills, setIncludeSkills] = useState(false);
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [creatingLink, setCreatingLink] = useState(false);
  const [copiedFlag, setCopiedFlag] = useState(false);

  useEffect(() => {
    if (!open || !payload) return;
    setTitleDraft(payload.title);
    setTitlesOnly(false);
    setShareUrl(null);
    setCopiedFlag(false);
    setIncludeSkills(Boolean(payload.milestoneSkills && payload.milestoneSkills.length > 0));
  }, [open, payload]);

  useEffect(() => {
    if (!open) return;
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeShare();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [closeShare, open]);

  const snapshot: ShareSnapshotPayload | null = useMemo(() => {
    if (!payload) return null;
    return {
      title: titleDraft.trim() || payload.title,
      subtitle: payload.subtitle,
      createdAt: new Date().toISOString(),
      tasks: payload.tasks,
      milestoneSkills: payload.milestoneSkills,
      options: { includeSubtasks, includeDetails, includeSkills },
    };
  }, [includeDetails, includeSkills, includeSubtasks, payload, titleDraft]);

  const plainText = useMemo(() => {
    if (!snapshot) return '';
    if (titlesOnly) {
      return formatShareTitlesOnly(snapshot, { includeSubtasks });
    }
    return formatSharePlainText(snapshot, {
      includeSubtasks,
      includeDetails,
      includeSkills,
      locale,
    });
  }, [includeDetails, includeSkills, includeSubtasks, locale, snapshot, titlesOnly]);

  const cleanMarkdown = useMemo(() => {
    if (!snapshot) return '';
    return formatShareCleanMarkdown(snapshot, {
      includeSubtasks,
      includeDetails,
      includeSkills,
      locale,
    });
  }, [includeDetails, includeSkills, includeSubtasks, locale, snapshot]);

  useEffect(() => {
    if (!open || tab !== 'image' || !snapshot) {
      return;
    }
    const canvas = renderShareCardCanvas(snapshot, {
      includeSubtasks,
      includeDetails,
      includeSkills,
      locale,
    });
    setPreviewDataUrl(canvas.toDataURL('image/png'));
  }, [includeDetails, includeSkills, includeSubtasks, locale, open, snapshot, tab]);

  if (!open || !payload || !snapshot) {
    return null;
  }

  const flashCopied = () => {
    setCopiedFlag(true);
    window.setTimeout(() => setCopiedFlag(false), 1600);
  };

  const handleCopyText = async () => {
    const content = tab === 'markdown' ? cleanMarkdown : plainText;
    const ok = await copyTextToClipboard(content);
    if (ok) {
      flashCopied();
      showNotice(t.contextMenu.copiedMarkdownToast, 'success');
    } else {
      showNotice(t.contextMenu.copyFailedToast, 'warning');
    }
  };

  const handleCopyImage = async () => {
    const ok = await copyShareCardPng(snapshot, {
      includeSubtasks,
      includeDetails,
      includeSkills,
      locale,
    });
    if (ok) {
      flashCopied();
      showNotice(t.share.imageCopiedToast, 'success');
    } else {
      await downloadShareCardPng(snapshot, {
        includeSubtasks,
        includeDetails,
        includeSkills,
        locale,
      });
      showNotice(t.share.imageCopyFallbackToast, 'default');
    }
  };

  const handleDownloadImage = async () => {
    const ok = await downloadShareCardPng(snapshot, {
      includeSubtasks,
      includeDetails,
      includeSkills,
      locale,
    });
    if (ok) {
      showNotice(t.share.imageDownloadedToast, 'success');
    }
  };

  const handleCreateLink = async () => {
    setCreatingLink(true);
    try {
      const res = await createRemoteShare({
        title: snapshot.title,
        subtitle: snapshot.subtitle,
        tasks: snapshot.tasks,
        milestoneSkills: includeSkills ? snapshot.milestoneSkills : undefined,
        options: { includeSubtasks, includeDetails, includeSkills },
      });
      setShareUrl(res.shareUrl);
      await copyTextToClipboard(res.shareUrl);
      flashCopied();
      showNotice(t.share.linkCreatedToast, 'success');
    } catch {
      showNotice(t.share.linkFailedToast, 'warning');
    } finally {
      setCreatingLink(false);
    }
  };

  const handleCopyLink = async () => {
    if (!shareUrl) return;
    const ok = await copyTextToClipboard(shareUrl);
    if (ok) {
      flashCopied();
      showNotice(t.share.linkCopiedToast, 'success');
    }
  };

  const tabs: Array<{ id: ShareTab; label: string; icon: React.ReactNode }> = [
    { id: 'text', label: t.share.tabText, icon: <MessageSquareText className="h-3.5 w-3.5" /> },
    { id: 'image', label: t.share.tabImage, icon: <ImageIcon className="h-3.5 w-3.5" /> },
    { id: 'link', label: t.share.tabLink, icon: <Link2 className="h-3.5 w-3.5" /> },
    { id: 'markdown', label: t.share.tabMarkdown, icon: <FileCode2 className="h-3.5 w-3.5" /> },
  ];

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4">
      <button
        type="button"
        aria-label={t.confirm.cancel}
        onClick={closeShare}
        className="animate-scrim-enter fixed inset-0 bg-black/45 backdrop-blur-[2px]"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t.share.modalTitle}
        className="animate-sheet-enter surface-floating relative z-10 flex max-h-[92dvh] w-full max-w-[620px] flex-col overflow-hidden rounded-[var(--radius-card)] border border-line shadow-[var(--shadow-floating)] sm:max-h-[88vh]"
      >
        {/* Header */}
        <header className="flex items-center justify-between gap-3 border-b border-line/80 px-4 py-3 sm:px-5 sm:py-3.5">
          <div className="flex items-center gap-2">
            <Share2 className="h-4 w-4 text-accent" />
            <h2 className="text-[15px] font-semibold text-ink-primary">{t.share.modalTitle}</h2>
          </div>
          <button
            type="button"
            onClick={closeShare}
            aria-label={t.confirm.cancel}
            className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-control)] text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Controls: Title + Format tabs + Options */}
        <div className="space-y-3 border-b border-line/70 bg-surface-subtle/35 px-4 py-3 sm:px-5 sm:py-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="share-title-input" className="text-[12px] font-medium text-ink-muted">
              {t.share.titleLabel}
            </label>
            <input
              id="share-title-input"
              type="text"
              value={titleDraft}
              onChange={(event) => {
                setTitleDraft(event.target.value);
                setShareUrl(null);
              }}
              className="h-8 min-w-0 flex-1 rounded-[var(--radius-control)] border border-line bg-surface px-2.5 text-[13px] font-medium text-ink-primary focus:border-line-strong focus:outline-none sm:min-w-[200px]"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="grid w-full grid-cols-2 rounded-[var(--radius-control)] border border-line bg-surface p-0.5 sm:inline-flex sm:w-auto sm:flex-wrap sm:items-center">
              {tabs.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={tab === item.id}
                  onClick={() => setTab(item.id)}
                  className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-[calc(var(--radius-control)-2px)] px-2.5 text-[12px] font-medium transition-colors sm:h-7 ${
                    tab === item.id
                      ? 'bg-ink-primary text-canvas'
                      : 'text-ink-muted hover:text-ink-primary'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[12px] text-ink-secondary">
              {tab === 'text' && (
                <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-ink-primary">
                  <input
                    type="checkbox"
                    checked={titlesOnly}
                    onChange={(e) => setTitlesOnly(e.target.checked)}
                    className="h-3.5 w-3.5 accent-accent"
                  />
                  <span>{t.share.titlesOnlyMode}</span>
                </label>
              )}
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={includeSubtasks}
                  onChange={(e) => {
                    setIncludeSubtasks(e.target.checked);
                    setShareUrl(null);
                  }}
                  className="h-3.5 w-3.5 accent-accent"
                />
                <span>{t.share.includeSubtasks}</span>
              </label>
              {!(tab === 'text' && titlesOnly) && (
                <>
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={includeDetails}
                      onChange={(e) => {
                        setIncludeDetails(e.target.checked);
                        setShareUrl(null);
                      }}
                      className="h-3.5 w-3.5 accent-accent"
                    />
                    <span>{t.share.includeDetails}</span>
                  </label>
                  {tab !== 'image' && (
                    <label className="inline-flex cursor-pointer items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={includeSkills}
                        onChange={(e) => {
                          setIncludeSkills(e.target.checked);
                          setShareUrl(null);
                        }}
                        className="h-3.5 w-3.5 accent-accent"
                      />
                      <span>{t.share.includeSkills}</span>
                    </label>
                  )}
                </>
              )}
            </div>
          </div>
        </div>

        {/* Preview Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {(tab === 'text' || tab === 'markdown') && (
            <pre className="max-h-[340px] overflow-auto whitespace-pre-wrap break-words rounded-[var(--radius-control)] border border-line bg-canvas/70 p-3.5 font-sans text-[13px] leading-relaxed text-ink-primary">
              {tab === 'markdown' ? cleanMarkdown : plainText}
            </pre>
          )}

          {tab === 'image' && (
            <div className="flex justify-center overflow-auto rounded-[var(--radius-control)] border border-line bg-canvas/60 p-3">
              {previewDataUrl && (
                <img
                  src={previewDataUrl}
                  alt={snapshot.title}
                  className="max-h-[360px] w-auto rounded-[8px] shadow-[var(--shadow-card)]"
                />
              )}
            </div>
          )}

          {tab === 'link' && (
            <div className="space-y-3 rounded-[var(--radius-control)] border border-line bg-surface-subtle/50 p-4">
              <p className="text-[12.5px] leading-relaxed text-ink-secondary">
                {syncMode === 'api' ? t.share.linkHintOnline : t.share.linkHintOffline}
              </p>

              {shareUrl && (
                <div className="flex items-center gap-2 rounded-[var(--radius-control)] border border-line bg-surface px-3 py-2">
                  <Link2 className="h-3.5 w-3.5 shrink-0 text-done-fg" />
                  <code className="min-w-0 flex-1 truncate font-mono text-[12px] text-ink-primary">
                    {shareUrl}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopyLink()}
                    className="inline-flex h-7 shrink-0 items-center gap-1 rounded-[var(--radius-control)] border border-line bg-surface-subtle px-2.5 text-[11.5px] font-medium text-ink-primary transition-colors hover:bg-surface-hover"
                  >
                    {copiedFlag ? (
                      <Check className="h-3 w-3 text-done-fg" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>{t.share.copyLinkButton}</span>
                  </button>
                  <a
                    href={shareUrl}
                    target="_blank"
                    rel="noreferrer"
                    onClick={(event) => {
                      if (isIosNativeApp()) {
                        event.preventDefault();
                        void openNativeBrowser(shareUrl);
                      }
                    }}
                    className="inline-flex h-7 shrink-0 items-center gap-1 rounded-[var(--radius-control)] bg-accent px-2.5 text-[11.5px] font-medium text-accent-fg transition-colors hover:bg-accent-hover"
                  >
                    <ExternalLink className="h-3 w-3" />
                    <span>{t.share.openLinkButton}</span>
                  </a>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer actions */}
        <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-line/80 bg-surface-subtle/35 px-4 py-3 sm:px-5">
          {(tab === 'text' || tab === 'markdown') && (
            <>
              {canUseNativeShareSheet() && (
                <button
                  type="button"
                  onClick={() =>
                    void openNativeShareSheet({
                      title: titleDraft.trim() || snapshot.title,
                      text: tab === 'markdown' ? cleanMarkdown : plainText,
                    })
                  }
                  className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] border border-line bg-surface px-3.5 text-[12.5px] font-medium text-ink-primary transition-colors hover:border-line-strong hover:bg-surface-hover"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span>{t.contextMenu.bulkShareButton}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleCopyText()}
                className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] bg-accent px-4 text-[12.5px] font-medium text-accent-fg transition-colors hover:bg-accent-hover"
              >
                {copiedFlag ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>
                  {tab === 'markdown' ? t.share.copyMarkdownButton : t.share.copyTextButton}
                </span>
              </button>
            </>
          )}

          {tab === 'image' && (
            <>
              <button
                type="button"
                onClick={() => void handleDownloadImage()}
                className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] border border-line bg-surface px-3.5 text-[12.5px] font-medium text-ink-primary transition-colors hover:border-line-strong hover:bg-surface-hover"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{t.share.downloadImageButton}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleCopyImage()}
                className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] bg-accent px-4 text-[12.5px] font-medium text-accent-fg transition-colors hover:bg-accent-hover"
              >
                {copiedFlag ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{t.share.copyImageButton}</span>
              </button>
            </>
          )}

          {tab === 'link' && (
            <>
              {shareUrl && canUseNativeShareSheet() && (
                <button
                  type="button"
                  onClick={() =>
                    void openNativeShareSheet({
                      title: titleDraft.trim() || snapshot.title,
                      url: shareUrl,
                    })
                  }
                  className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] border border-line bg-surface px-3.5 text-[12.5px] font-medium text-ink-primary transition-colors hover:border-line-strong hover:bg-surface-hover"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span>{t.contextMenu.bulkShareButton}</span>
                </button>
              )}
              <button
                type="button"
                disabled={syncMode !== 'api' || creatingLink}
                onClick={() => void handleCreateLink()}
                className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] bg-accent px-4 text-[12.5px] font-medium text-accent-fg transition-colors hover:bg-accent-hover disabled:opacity-40"
              >
                <Link2 className="h-3.5 w-3.5" />
                <span>{creatingLink ? t.share.creatingLink : t.share.createLinkButton}</span>
              </button>
            </>
          )}
        </footer>
      </div>
    </div>,
    document.body,
  );
}
