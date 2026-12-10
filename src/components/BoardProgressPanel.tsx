import { Check, ChevronDown, Layers, Sparkles } from 'lucide-react';
import { useMemo, useState } from 'react';
import { compareNaturalNames, normalizeProjectName, normalizeWorkItemName } from '@/domain/project';
import { findMilestoneSkillConfig } from '@/domain/skill';
import { isTaskCompleted, type ScheduleTask, type TaskStatus } from '@/domain/task';
import { useI18n } from '@/i18n/useI18n';
import { useMilestoneSkillStore } from '@/store/useMilestoneSkillStore';
import { useTaskStore } from '@/store/useTaskStore';
import { openMilestoneContextMenu, openProjectContextMenu } from '@/utils/openEntityContextMenu';

export const UNGROUPED_BOARD_GROUP_KEY = '__ungrouped__';

interface RingSegment {
  id: string;
  ratio: number;
  color: string;
}

interface ProgressRingProps {
  size: number;
  strokeWidth: number;
  segments: RingSegment[];
  children?: React.ReactNode;
}

function ProgressRing({ size, strokeWidth, segments, children }: ProgressRingProps) {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  let accumulated = 0;

  return (
    <div
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--color-line)"
          strokeWidth={strokeWidth}
          opacity={0.75}
        />
        <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
          {segments.map((seg) => {
            if (seg.ratio <= 0) return null;
            const length = seg.ratio * circumference;
            const dashOffset = -accumulated * circumference;
            accumulated += seg.ratio;
            return (
              <circle
                key={seg.id}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={seg.color}
                strokeWidth={strokeWidth}
                strokeDasharray={`${length} ${circumference}`}
                strokeDashoffset={dashOffset}
                strokeLinecap="butt"
                className="transition-[stroke-dasharray,stroke-dashoffset] duration-300 ease-out"
              />
            );
          })}
        </g>
      </svg>
      {children && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          {children}
        </div>
      )}
    </div>
  );
}

interface ProgressGroupItem {
  key: string;
  label: string;
  total: number;
  done: number;
  inReview: number;
  inProgress: number;
  blocked: number;
}

interface BoardProgressPanelProps {
  tasks: ScheduleTask[];
  selectedProject: string | null;
  activeGroupKey: string | null;
  onSelectGroupKey: (key: string | null) => void;
}

const ORDERED_BAR_STATUSES: Array<{ status: TaskStatus; color: string; dotClass: string }> = [
  { status: 'done', color: 'var(--color-done-fg)', dotClass: 'bg-done-fg' },
  { status: 'in_review', color: 'var(--color-review-fg)', dotClass: 'bg-review-fg' },
  { status: 'in_progress', color: 'var(--color-progress-fg)', dotClass: 'bg-progress-fg' },
  { status: 'blocked', color: 'var(--color-blocked-fg)', dotClass: 'bg-blocked-fg' },
  { status: 'todo', color: 'var(--color-line-strong)', dotClass: 'bg-ink-muted/55' },
];

export function BoardProgressPanel({
  tasks,
  selectedProject,
  activeGroupKey,
  onSelectGroupKey,
}: BoardProgressPanelProps) {
  const { t } = useI18n();
  const allTasks = useTaskStore((state) => state.tasks);
  const milestoneSkills = useMilestoneSkillStore((state) => state.items);
  const [groupsExpanded, setGroupsExpanded] = useState(false);

  const stats = useMemo(() => {
    const counts: Record<TaskStatus, number> = {
      todo: 0,
      in_progress: 0,
      blocked: 0,
      in_review: 0,
      done: 0,
    };
    const parentIds = new Set<string>();
    for (const task of tasks) {
      counts[task.status] += 1;
      parentIds.add(task.id);
    }

    let subTotal = 0;
    let subDone = 0;
    for (const item of allTasks) {
      if (item.parentId && parentIds.has(item.parentId)) {
        subTotal += 1;
        if (isTaskCompleted(item)) subDone += 1;
      }
    }

    const total = tasks.length;
    const donePct = total === 0 ? 0 : Math.round((counts.done / total) * 100);
    return { counts, total, donePct, subTotal, subDone };
  }, [allTasks, tasks]);

  // Group breakdown: prefer Milestones when any milestone exists; fall back to Projects in "All Projects" view
  const { groupKind, groups } = useMemo(() => {
    const hasMilestones = tasks.some((item) => Boolean(normalizeWorkItemName(item.workItem)));
    const useMilestone = hasMilestones || selectedProject !== null;

    if (!useMilestone) {
      const projMap = new Map<string, ProgressGroupItem>();
      for (const task of tasks) {
        const proj = normalizeProjectName(task.project);
        const key = proj ? proj.toLowerCase() : UNGROUPED_BOARD_GROUP_KEY;
        const label = proj ?? t.board.ungroupedLabel;
        const entry = projMap.get(key) ?? {
          key,
          label,
          total: 0,
          done: 0,
          inReview: 0,
          inProgress: 0,
          blocked: 0,
        };
        entry.total += 1;
        if (task.status === 'done') entry.done += 1;
        else if (task.status === 'in_review') entry.inReview += 1;
        else if (task.status === 'in_progress') entry.inProgress += 1;
        else if (task.status === 'blocked') entry.blocked += 1;
        projMap.set(key, entry);
      }
      const list = [...projMap.values()].sort((a, b) => {
        if (a.key === UNGROUPED_BOARD_GROUP_KEY) return 1;
        if (b.key === UNGROUPED_BOARD_GROUP_KEY) return -1;
        return compareNaturalNames(a.label, b.label);
      });
      return { groupKind: 'project' as const, groups: list.length > 1 ? list : [] };
    }

    const wiMap = new Map<string, ProgressGroupItem>();
    for (const task of tasks) {
      const wi = normalizeWorkItemName(task.workItem);
      const key = wi ? wi.toLowerCase() : UNGROUPED_BOARD_GROUP_KEY;
      const label = wi ?? t.board.ungroupedLabel;
      const entry = wiMap.get(key) ?? {
        key,
        label,
        total: 0,
        done: 0,
        inReview: 0,
        inProgress: 0,
        blocked: 0,
      };
      entry.total += 1;
      if (task.status === 'done') entry.done += 1;
      else if (task.status === 'in_review') entry.inReview += 1;
      else if (task.status === 'in_progress') entry.inProgress += 1;
      else if (task.status === 'blocked') entry.blocked += 1;
      wiMap.set(key, entry);
    }
    const list = [...wiMap.values()].sort((a, b) => {
      if (a.key === UNGROUPED_BOARD_GROUP_KEY) return 1;
      if (b.key === UNGROUPED_BOARD_GROUP_KEY) return -1;
      return compareNaturalNames(a.label, b.label);
    });
    return {
      groupKind: 'milestone' as const,
      groups: hasMilestones ? list : [],
    };
  }, [selectedProject, t.board.ungroupedLabel, tasks]);

  const totalSafe = Math.max(stats.total, 1);
  const ringSegments: RingSegment[] =
    stats.total === 0
      ? []
      : [
          { id: 'done', ratio: stats.counts.done / totalSafe, color: 'var(--color-done-fg)' },
          {
            id: 'in_review',
            ratio: stats.counts.in_review / totalSafe,
            color: 'var(--color-review-fg)',
          },
          {
            id: 'in_progress',
            ratio: stats.counts.in_progress / totalSafe,
            color: 'var(--color-progress-fg)',
          },
          {
            id: 'blocked',
            ratio: stats.counts.blocked / totalSafe,
            color: 'var(--color-blocked-fg)',
          },
        ];

  return (
    <section
      aria-label={t.board.progressOverviewAria}
      className="space-y-2.5 rounded-[var(--radius-card)] border border-line bg-surface p-3 shadow-[var(--shadow-card)] sm:px-4 sm:py-3"
    >
      {/* Top row: Compact Overall Circular Ring + 5-State Stacked Progress Bar */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-3">
          <ProgressRing size={46} strokeWidth={4.5} segments={ringSegments}>
            <span className="text-[12px] font-semibold tabular-nums text-ink-primary">
              {stats.donePct}%
            </span>
          </ProgressRing>

          <div className="space-y-0.5">
            <div className="text-[11px] font-medium text-ink-secondary">
              {t.board.overallProgress}
            </div>
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <span className="text-[13px] font-semibold tabular-nums text-ink-primary">
                {t.board.tasksCompleted(stats.counts.done, stats.total)}
              </span>
              {stats.subTotal > 0 && (
                <span className="text-[11px] tabular-nums text-ink-muted">
                  {t.board.subtasksCompleted(stats.subDone, stats.subTotal)}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="min-w-0 flex-1 space-y-1.5 md:max-w-[660px]">
          {/* Multi-segment stacked bar */}
          <div className="flex h-2 w-full overflow-hidden rounded-full bg-surface-subtle ring-1 ring-inset ring-line/60">
            {stats.total > 0 &&
              ORDERED_BAR_STATUSES.map(({ status, color }) => {
                const count = stats.counts[status];
                if (count === 0) return null;
                const widthPct = (count / stats.total) * 100;
                return (
                  <div
                    key={status}
                    title={`${t.status[status]}: ${count}`}
                    style={{
                      width: `${widthPct}%`,
                      backgroundColor: status === 'todo' ? 'transparent' : color,
                    }}
                    className="h-full transition-[width] duration-300 ease-out"
                  />
                );
              })}
          </div>

          {/* 5-state breakdown legend */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] sm:gap-x-3.5">
            {ORDERED_BAR_STATUSES.map(({ status, dotClass }) => {
              const count = stats.counts[status];
              return (
                <span
                  key={status}
                  className={`inline-flex items-center gap-1.5 tabular-nums ${
                    count > 0 ? 'text-ink-secondary' : 'text-ink-muted/65'
                  }`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} aria-hidden="true" />
                  <span>{t.status[status]}</span>
                  <span className="font-semibold text-ink-primary">{count}</span>
                </span>
              );
            })}
          </div>
        </div>
      </div>

      {/* Bottom row: Compact 1-line Milestone/Project Filter Strip (expandable to full progress ring cards) */}
      {groups.length > 0 && (
        <div className="space-y-2 border-t border-line/65 pt-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
              <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-ink-muted">
                <Layers className="h-3 w-3" />
                <span>
                  {groupKind === 'milestone'
                    ? t.board.milestoneProgressLabel
                    : t.board.projectProgressLabel}
                </span>
              </span>
              {!groupsExpanded && (
                <>
                  <button
                    type="button"
                    aria-pressed={activeGroupKey === null}
                    onClick={() => onSelectGroupKey(null)}
                    className={`inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-[var(--radius-pill)] px-2 text-[11px] font-medium transition-colors ${
                      activeGroupKey === null
                        ? 'bg-ink-primary text-canvas'
                        : 'border border-line/80 bg-surface-subtle/70 text-ink-secondary hover:border-line-strong hover:text-ink-primary'
                    }`}
                  >
                    {t.board.allGroups}
                  </button>
                  {groups.map((group) => {
                    const isActive = activeGroupKey === group.key;
                    const allDone = group.total > 0 && group.done === group.total;
                    return (
                      <button
                        key={group.key}
                        type="button"
                        aria-pressed={isActive}
                        onClick={() => onSelectGroupKey(isActive ? null : group.key)}
                        className={`inline-flex h-6 max-w-[180px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-pill)] px-2.5 text-[11px] font-medium transition-colors ${
                          isActive
                            ? 'bg-ink-primary text-canvas'
                            : 'border border-line/80 bg-surface-subtle/60 text-ink-primary hover:border-line-strong hover:bg-surface-hover/65'
                        }`}
                      >
                        <span className="truncate">{group.label}</span>
                        <span
                          className={`tabular-nums text-[10px] ${
                            isActive
                              ? 'text-canvas/80'
                              : allDone
                                ? 'text-done-fg'
                                : 'text-ink-muted'
                          }`}
                        >
                          {group.done}/{group.total}
                        </span>
                      </button>
                    );
                  })}
                </>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {groupsExpanded && activeGroupKey !== null && (
                <button
                  type="button"
                  onClick={() => onSelectGroupKey(null)}
                  className="text-[11px] font-medium text-accent transition-opacity hover:opacity-80"
                >
                  {t.board.allGroups}
                </button>
              )}
              <button
                type="button"
                aria-expanded={groupsExpanded}
                onClick={() => setGroupsExpanded((prev) => !prev)}
                className="inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-control)] px-1.5 text-[11px] font-medium text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink-primary"
              >
                <span>{groupsExpanded ? t.list.collapse : t.list.expand}</span>
                <ChevronDown
                  className={`h-3 w-3 transition-transform duration-150 ${
                    groupsExpanded ? 'rotate-180' : ''
                  }`}
                />
              </button>
            </div>
          </div>

          {groupsExpanded && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {groups.map((group) => {
                const pct = group.total === 0 ? 0 : Math.round((group.done / group.total) * 100);
                const allDone = group.total > 0 && group.done === group.total;
                const isActive = activeGroupKey === group.key;
                const gSafe = Math.max(group.total, 1);
                const miniSegments: RingSegment[] = [
                  { id: 'done', ratio: group.done / gSafe, color: 'var(--color-done-fg)' },
                  {
                    id: 'in_review',
                    ratio: group.inReview / gSafe,
                    color: 'var(--color-review-fg)',
                  },
                  {
                    id: 'in_progress',
                    ratio: group.inProgress / gSafe,
                    color: 'var(--color-progress-fg)',
                  },
                  {
                    id: 'blocked',
                    ratio: group.blocked / gSafe,
                    color: 'var(--color-blocked-fg)',
                  },
                ];

                const skillCfg =
                  groupKind === 'milestone' && group.key !== UNGROUPED_BOARD_GROUP_KEY
                    ? findMilestoneSkillConfig(milestoneSkills, selectedProject, group.label)
                    : undefined;

                return (
                  <button
                    key={group.key}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => onSelectGroupKey(isActive ? null : group.key)}
                    onContextMenu={(event) => {
                      if (group.key === UNGROUPED_BOARD_GROUP_KEY) return;
                      if (groupKind === 'milestone') {
                        openMilestoneContextMenu(event, {
                          project: selectedProject ?? undefined,
                          workItem: group.label,
                        });
                      } else {
                        openProjectContextMenu(event, { project: group.label });
                      }
                    }}
                    className={`flex items-center gap-2.5 rounded-[var(--radius-control)] border px-3 py-2 text-left transition-all ${
                      isActive
                        ? 'border-ink-primary/45 bg-surface-hover/85 shadow-[var(--shadow-card)]'
                        : 'border-line/80 bg-surface-subtle/50 hover:border-line-strong hover:bg-surface-hover/55'
                    }`}
                  >
                    <ProgressRing size={30} strokeWidth={3} segments={miniSegments}>
                      {allDone ? (
                        <Check className="h-3 w-3 text-done-fg" />
                      ) : (
                        <span className="text-[9px] font-semibold tabular-nums text-ink-secondary">
                          {pct}
                        </span>
                      )}
                    </ProgressRing>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="truncate text-[12px] font-medium text-ink-primary">
                          {group.label}
                        </span>
                        <span className="flex shrink-0 items-center gap-1.5">
                          {skillCfg && (
                            <span
                              title={
                                skillCfg.skills.map((s) => s.name).join(', ') || t.skills.rulesLabel
                              }
                              className="inline-flex items-center gap-0.5 rounded-full border border-accent/25 bg-surface px-1.5 py-px font-mono text-[9px] font-medium text-accent"
                            >
                              <Sparkles className="h-2.5 w-2.5" />
                              <span>{skillCfg.skills.length || 'R'}</span>
                            </span>
                          )}
                          <span
                            className={`text-[11px] font-medium tabular-nums ${
                              allDone ? 'text-done-fg' : 'text-ink-muted'
                            }`}
                          >
                            {group.done}/{group.total}
                          </span>
                        </span>
                      </div>
                      <div className="flex h-1 w-full overflow-hidden rounded-full bg-line/70">
                        {group.done > 0 && (
                          <div
                            className="h-full bg-done-fg transition-[width] duration-300"
                            style={{ width: `${(group.done / gSafe) * 100}%` }}
                          />
                        )}
                        {group.inReview > 0 && (
                          <div
                            className="h-full bg-review-fg transition-[width] duration-300"
                            style={{ width: `${(group.inReview / gSafe) * 100}%` }}
                          />
                        )}
                        {group.inProgress > 0 && (
                          <div
                            className="h-full bg-progress-fg transition-[width] duration-300"
                            style={{ width: `${(group.inProgress / gSafe) * 100}%` }}
                          />
                        )}
                        {group.blocked > 0 && (
                          <div
                            className="h-full bg-blocked-fg transition-[width] duration-300"
                            style={{ width: `${(group.blocked / gSafe) * 100}%` }}
                          />
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
