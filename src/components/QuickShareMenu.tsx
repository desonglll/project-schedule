import { CheckCircle2, Circle, Copy, Share2, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { formatLocalIsoDate } from '@/domain/deadline';
import {
  type CopyRangePreset,
  collectShareTaskBundle,
  formatSharePlainText,
  formatShareTitlesOnly,
  selectTasksByCopyPreset,
} from '@/domain/shareFormat';
import type { ScheduleTask } from '@/domain/task';
import { useI18n } from '@/i18n/useI18n';
import { isIosNativeApp, showNativeActionSheet, triggerHaptic } from '@/native/capacitor';
import { useMilestoneSkillStore } from '@/store/useMilestoneSkillStore';
import { useShareModalStore } from '@/store/useShareModalStore';
import { useTaskStore } from '@/store/useTaskStore';
import { copyTextToClipboard } from '@/utils/clipboard';

interface QuickShareMenuProps {
  scopedTasks: readonly ScheduleTask[];
  now?: Date;
  scopeLabel?: string;
}

export function QuickShareMenu({ scopedTasks, now: propNow, scopeLabel }: QuickShareMenuProps) {
  const { t, locale } = useI18n();
  const allTasks = useTaskStore((state) => state.tasks);
  const showNotice = useTaskStore((state) => state.showNotice);
  const milestoneSkills = useMilestoneSkillStore((state) => state.items);
  const openShare = useShareModalStore((state) => state.openShare);

  const [open, setOpen] = useState(false);
  const [titlesOnly, setTitlesOnly] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (event: MouseEvent) => {
      if (containerRef.current?.contains(event.target as Node)) return;
      setOpen(false);
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  const todayKey = propNow ? formatLocalIsoDate(propNow) : formatLocalIsoDate(new Date());
  const presetCounts = useMemo(() => {
    const refNow = propNow ?? new Date();
    void todayKey;
    return {
      today_done: selectTasksByCopyPreset(scopedTasks, 'today_done', refNow).length,
      today_active: selectTasksByCopyPreset(scopedTasks, 'today_active', refNow).length,
      today_all: selectTasksByCopyPreset(scopedTasks, 'today_all', refNow).length,
      schedule_done: selectTasksByCopyPreset(scopedTasks, 'schedule_done', refNow).length,
      schedule_active: selectTasksByCopyPreset(scopedTasks, 'schedule_active', refNow).length,
    };
  }, [propNow, scopedTasks, todayKey]);

  const buildPresetTitle = (preset: CopyRangePreset, label: string): string => {
    const dateTag = formatLocalIsoDate(new Date());
    const prefix = scopeLabel ? `${scopeLabel} · ` : '';
    const suffix = preset.startsWith('today_') ? ` (${dateTag})` : '';
    return `${prefix}${label}${suffix}`;
  };

  const handleQuickCopy = async (preset: CopyRangePreset, label: string) => {
    const now = new Date();
    const roots = selectTasksByCopyPreset(scopedTasks, preset, now);
    if (roots.length === 0) {
      showNotice(t.share.emptyPresetToast, 'warning');
      setOpen(false);
      return;
    }
    const { bundle } = collectShareTaskBundle(roots, allTasks);
    const title = buildPresetTitle(preset, label);
    const text = titlesOnly
      ? formatShareTitlesOnly({ tasks: bundle })
      : formatSharePlainText(
          { title, tasks: bundle, milestoneSkills },
          { includeSubtasks: true, includeDetails: true, locale },
          now,
        );
    const ok = await copyTextToClipboard(text);
    showNotice(
      ok
        ? titlesOnly
          ? t.contextMenu.copiedTitlesToast(roots.length)
          : t.contextMenu.copiedSelectedToast(roots.length)
        : t.contextMenu.copyFailedToast,
      ok ? 'success' : 'warning',
    );
    setOpen(false);
  };

  const handleOpenPresetShare = (preset: CopyRangePreset, label: string) => {
    const now = new Date();
    const roots = selectTasksByCopyPreset(scopedTasks, preset, now);
    if (roots.length === 0) {
      showNotice(t.share.emptyPresetToast, 'warning');
      setOpen(false);
      return;
    }
    const { bundle } = collectShareTaskBundle(roots, allTasks);
    openShare({
      title: buildPresetTitle(preset, label),
      tasks: bundle,
      milestoneSkills,
    });
    setOpen(false);
  };

  const todayRows: Array<{ preset: CopyRangePreset; label: string; doneTone?: boolean }> = [
    { preset: 'today_done', label: t.share.todayDone, doneTone: true },
    { preset: 'today_active', label: t.share.todayActive },
    { preset: 'today_all', label: t.share.todayAll },
  ];

  const scheduleRows: Array<{ preset: CopyRangePreset; label: string; doneTone?: boolean }> = [
    { preset: 'schedule_done', label: t.share.scheduleDone, doneTone: true },
    { preset: 'schedule_active', label: t.share.scheduleActive },
  ];

  const renderRow = (row: { preset: CopyRangePreset; label: string; doneTone?: boolean }) => {
    const count = presetCounts[row.preset];
    return (
      <div
        key={row.preset}
        className="flex items-center justify-between gap-1 rounded-[var(--radius-control)] px-2 py-1 text-[12px] transition-colors hover:bg-surface-hover"
      >
        <button
          type="button"
          onClick={() => void handleQuickCopy(row.preset, row.label)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left text-ink-primary"
        >
          {row.doneTone ? (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-done-fg" />
          ) : (
            <Circle className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
          )}
          <span className="truncate">{row.label}</span>
          <span className="shrink-0 rounded-full bg-surface-subtle px-1.5 py-px text-[10.5px] font-medium tabular-nums text-ink-muted">
            {count}
          </span>
        </button>

        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={() => void handleQuickCopy(row.preset, row.label)}
            title={t.share.copyTextButton}
            aria-label={`${t.share.copyTextButton}: ${row.label}`}
            className="inline-flex h-6 w-6 items-center justify-center rounded-[6px] text-ink-muted transition-colors hover:bg-surface hover:text-ink-primary"
          >
            <Copy className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => handleOpenPresetShare(row.preset, row.label)}
            title={t.share.openSharePanel}
            aria-label={`${t.share.openSharePanel}: ${row.label}`}
            className="inline-flex h-6 w-6 items-center justify-center rounded-[6px] text-ink-muted transition-colors hover:bg-surface hover:text-ink-primary"
          >
            <Share2 className="h-3 w-3" />
          </button>
        </div>
      </div>
    );
  };

  const handleTriggerClick = () => {
    if (!isIosNativeApp()) {
      setOpen((prev) => !prev);
      return;
    }
    triggerHaptic('selection');
    const allPresets = [...todayRows, ...scheduleRows];
    void showNativeActionSheet({
      title: t.share.quickMenuTitle,
      options: [
        ...allPresets.map((row) => ({
          title: `${row.label} (${presetCounts[row.preset]})`,
        })),
        { title: t.confirm.cancel, style: 'cancel' as const },
      ],
    }).then((idx) => {
      if (idx !== null && allPresets[idx]) {
        const chosen = allPresets[idx];
        handleOpenPresetShare(chosen.preset, chosen.label);
      }
    });
  };

  return (
    <div className="relative shrink-0" ref={containerRef}>
      <button
        type="button"
        onClick={handleTriggerClick}
        aria-expanded={open}
        aria-haspopup="menu"
        title={t.share.quickMenuTitle}
        aria-label={t.share.quickMenuAria}
        className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-control)] border transition-colors ${
          open
            ? 'border-ink-primary bg-ink-primary text-canvas'
            : 'border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink-primary'
        }`}
      >
        <Share2 className="h-3.5 w-3.5" />
      </button>

      {open && (
        <>
          <button
            type="button"
            aria-label={t.confirm.cancel}
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-40 bg-black/25 backdrop-blur-[1px] sm:hidden"
          />
          <div
            role="menu"
            className="surface-floating animate-popover-enter fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-50 rounded-[var(--radius-card)] border border-line p-2.5 shadow-[var(--shadow-floating)] sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-0 sm:top-10 sm:w-[272px] sm:p-2"
          >
            <div className="mb-2 flex items-center justify-between gap-2 border-b border-line/70 px-1.5 pb-2">
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-ink-secondary">
                <Sparkles className="h-3 w-3 opacity-70" />
                <span>{t.share.quickMenuTitle}</span>
              </span>
              <div className="inline-flex rounded-[6px] border border-line bg-surface-subtle p-0.5 text-[10.5px]">
                <button
                  type="button"
                  aria-pressed={!titlesOnly}
                  onClick={() => setTitlesOnly(false)}
                  className={`rounded-[4px] px-1.5 py-0.5 font-medium transition-colors ${
                    !titlesOnly
                      ? 'bg-surface text-ink-primary shadow-[var(--shadow-card)]'
                      : 'text-ink-muted hover:text-ink-primary'
                  }`}
                >
                  {t.share.fullTextMode}
                </button>
                <button
                  type="button"
                  aria-pressed={titlesOnly}
                  onClick={() => setTitlesOnly(true)}
                  className={`rounded-[4px] px-1.5 py-0.5 font-medium transition-colors ${
                    titlesOnly
                      ? 'bg-surface text-ink-primary shadow-[var(--shadow-card)]'
                      : 'text-ink-muted hover:text-ink-primary'
                  }`}
                >
                  {t.share.titlesOnlyMode}
                </button>
              </div>
            </div>

            <div className="mb-1 px-2 text-[11px] font-semibold text-ink-muted">
              {t.share.todaySection}
            </div>
            <div className="space-y-0.5">{todayRows.map(renderRow)}</div>

            <div className="my-1.5 border-t border-line/70" />

            <div className="mb-1 px-2 text-[11px] font-semibold text-ink-muted">
              {t.share.scheduleSection}
            </div>
            <div className="space-y-0.5">{scheduleRows.map(renderRow)}</div>
          </div>
        </>
      )}
    </div>
  );
}
