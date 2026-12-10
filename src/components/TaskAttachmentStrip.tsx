import { Download, FileText, X } from 'lucide-react';
import { resolveBackendAssetUrl } from '@/api/scheduleApi';
import { isImageAttachment, type TaskAttachment } from '@/domain/task';
import { useI18n } from '@/i18n/useI18n';
import { isIosNativeApp, openNativeBrowser } from '@/native/capacitor';

interface TaskAttachmentStripProps {
  attachments: TaskAttachment[];
  onRemove: (attachmentId: string) => void;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function TaskAttachmentStrip({ attachments, onRemove }: TaskAttachmentStripProps) {
  const { t } = useI18n();

  if (attachments.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-wrap gap-2 pt-0.5">
      {attachments.map((att) => {
        const isImg = isImageAttachment(att);
        const resolvedUrl = resolveBackendAssetUrl(att.url);
        return (
          <div
            key={att.id}
            className="flex max-w-[220px] items-center gap-2 rounded-[var(--radius-control)] border border-line/80 bg-surface-subtle/60 px-2 py-1"
          >
            {isImg ? (
              <a
                href={resolvedUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(event) => {
                  if (isIosNativeApp() && /^https?:\/\//i.test(resolvedUrl)) {
                    event.preventDefault();
                    void openNativeBrowser(resolvedUrl);
                  }
                }}
                className="h-7 w-7 shrink-0 overflow-hidden rounded border border-line/70 bg-surface"
              >
                <img src={resolvedUrl} alt={att.name} className="h-full w-full object-cover" />
              </a>
            ) : (
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded border border-line/70 bg-surface text-ink-secondary">
                <FileText className="h-3.5 w-3.5" />
              </span>
            )}

            <div className="min-w-0 flex-1">
              <a
                href={resolvedUrl}
                download={att.name}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(event) => {
                  if (isIosNativeApp() && /^https?:\/\//i.test(resolvedUrl)) {
                    event.preventDefault();
                    void openNativeBrowser(resolvedUrl);
                  }
                }}
                className="block truncate text-[var(--text-micro)] font-medium text-ink-primary hover:underline"
              >
                {att.name}
              </a>
              <div className="text-[var(--text-micro)] tabular-nums text-ink-muted opacity-80">
                {formatFileSize(att.size)}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-0.5">
              <a
                href={resolvedUrl}
                download={att.name}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(event) => {
                  if (isIosNativeApp() && /^https?:\/\//i.test(resolvedUrl)) {
                    event.preventDefault();
                    void openNativeBrowser(resolvedUrl);
                  }
                }}
                aria-label={t.details.downloadAttachmentAria(att.name)}
                className="inline-flex h-5 w-5 items-center justify-center rounded text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink-primary"
              >
                <Download className="h-3 w-3" />
              </a>
              <button
                type="button"
                onClick={() => onRemove(att.id)}
                aria-label={t.details.removeAttachmentAria(att.name)}
                className="inline-flex h-5 w-5 items-center justify-center rounded text-ink-muted transition-colors hover:bg-overdue-bg hover:text-overdue-fg"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
