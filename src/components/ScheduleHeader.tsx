import { CheckCircle2, Download, HardDrive, MoreHorizontal, RotateCcw, Upload } from 'lucide-react';
import { type ChangeEvent, useEffect, useRef, useState } from 'react';
import { describeDeadline, formatLocalIsoDate } from '@/domain/deadline';
import { isTaskCompleted, isTaskQueued, type ScheduleTask } from '@/domain/task';
import { serializeTasksForExport } from '@/storage/taskStorage';

interface ScheduleHeaderProps {
  tasks: ScheduleTask[];
  lastSavedAt: string | null;
  onImportJson: (rawJson: string) => number;
  onResetStarter: () => void;
}

export function ScheduleHeader({
  tasks,
  lastSavedAt,
  onImportJson,
  onResetStarter,
}: ScheduleHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const todayIso = formatLocalIsoDate();
  const todayFormatted = new Intl.DateTimeFormat('zh-CN', {
    month: 'long',
    day: 'numeric',
    weekday: 'short',
  }).format(new Date());

  const activeTasks = tasks.filter((t) => !isTaskCompleted(t));
  const inProgressCount = activeTasks.filter((t) => t.status === 'in_progress').length;
  const queuedCount = activeTasks.filter(isTaskQueued).length;
  const dueOrOverdueCount = activeTasks.filter((t) => {
    const urgency = describeDeadline(t.deadline, todayIso).urgency;
    return urgency === 'today' || urgency === 'overdue';
  }).length;
  const doneCount = tasks.length - activeTasks.length;

  useEffect(() => {
    if (!menuOpen) {
      return;
    }
    const handleOutsideClick = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutsideClick);
    return () => window.removeEventListener('mousedown', handleOutsideClick);
  }, [menuOpen]);

  useEffect(() => {
    if (!notice) {
      return;
    }
    const timer = window.setTimeout(() => setNotice(null), 3200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const handleExport = () => {
    const json = serializeTasksForExport(tasks);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `project-schedule-${todayIso}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    setMenuOpen(false);
    setNotice('已导出排期 JSON 文件');
  };

  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    try {
      const content = await file.text();
      const count = onImportJson(content);
      setNotice(`已导入 ${count} 条排期任务`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '导入失败，请检查 JSON 格式');
    }
    setMenuOpen(false);
  };

  const handleReset = () => {
    onResetStarter();
    setMenuOpen(false);
    setNotice('已恢复示例排期数据');
  };

  return (
    <header className="flex flex-col gap-4 pb-5 border-b border-line">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <h1 className="text-[var(--text-heading)] font-semibold tracking-tight text-ink-primary">
              项目排期
            </h1>
            <span className="inline-flex items-center gap-1 rounded-[var(--radius-pill)] border border-line bg-surface px-2 py-0.5 text-[var(--text-micro)] text-ink-muted">
              <HardDrive className="h-3 w-3" />
              {lastSavedAt ? '已自动记忆' : '本地持久化'}
            </span>
          </div>
          <p className="text-[var(--text-caption)] text-ink-secondary">
            {todayFormatted} · 默认按截止日期升序排列，支持随时插队与状态跟踪
          </p>
        </div>

        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] border border-line bg-surface text-ink-secondary transition-colors hover:border-line-strong hover:bg-surface-hover hover:text-ink-primary"
            aria-label="数据管理选项"
            aria-expanded={menuOpen}
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>

          {menuOpen && (
            <div className="absolute right-0 top-10 z-20 w-44 rounded-[var(--radius-card)] border border-line bg-surface p-1.5 shadow-[var(--shadow-floating)]">
              <button
                type="button"
                onClick={handleExport}
                className="flex w-full items-center gap-2 rounded-[var(--radius-control)] px-2.5 py-1.5 text-left text-[var(--text-caption)] text-ink-primary transition-colors hover:bg-surface-hover"
              >
                <Download className="h-3.5 w-3.5 text-ink-secondary" />
                导出备份 JSON
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full items-center gap-2 rounded-[var(--radius-control)] px-2.5 py-1.5 text-left text-[var(--text-caption)] text-ink-primary transition-colors hover:bg-surface-hover"
              >
                <Upload className="h-3.5 w-3.5 text-ink-secondary" />
                导入备份 JSON
              </button>
              <div className="my-1 border-t border-line" />
              <button
                type="button"
                onClick={handleReset}
                className="flex w-full items-center gap-2 rounded-[var(--radius-control)] px-2.5 py-1.5 text-left text-[var(--text-caption)] text-ink-secondary transition-colors hover:bg-surface-hover hover:text-ink-primary"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                恢复示例数据
              </button>
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleImportFile}
            className="hidden"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <MetricChip label="待完成" value={activeTasks.length} tone="neutral" />
          <MetricChip label="进行中" value={inProgressCount} tone="progress" />
          <MetricChip label="插队优先" value={queuedCount} tone="queue" />
          {dueOrOverdueCount > 0 && (
            <MetricChip label="今日/逾期" value={dueOrOverdueCount} tone="urgent" />
          )}
          <MetricChip label="已完成" value={doneCount} tone="done" />
        </div>

        {notice && (
          <div className="inline-flex items-center gap-1.5 rounded-[var(--radius-pill)] border border-done-line bg-done-bg px-2.5 py-1 text-[var(--text-micro)] text-done-fg">
            <CheckCircle2 className="h-3 w-3" />
            {notice}
          </div>
        )}
      </div>
    </header>
  );
}

interface MetricChipProps {
  label: string;
  value: number;
  tone: 'neutral' | 'progress' | 'queue' | 'urgent' | 'done';
}

const METRIC_TONE_CLASSES: Record<MetricChipProps['tone'], string> = {
  neutral: 'border-line bg-surface text-ink-secondary',
  progress: 'border-progress-line bg-progress-bg text-progress-fg',
  queue: 'border-queue-line bg-queue-bg text-queue-fg',
  urgent: 'border-overdue-line bg-overdue-bg text-overdue-fg',
  done: 'border-done-line bg-done-bg text-done-fg',
};

function MetricChip({ label, value, tone }: MetricChipProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[var(--radius-pill)] border px-2.5 py-1 text-[var(--text-caption)] ${METRIC_TONE_CLASSES[tone]}`}
    >
      <span>{label}</span>
      <span className="font-semibold tabular-nums">{value}</span>
    </span>
  );
}
