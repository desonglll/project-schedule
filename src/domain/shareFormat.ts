import { describeDeadline, extractLocalDateTimeParts, formatLocalIsoDate } from './deadline.ts';
import { normalizeWorkItemName } from './project.ts';
import { sortTasksForSchedule } from './scheduleSort.ts';
import {
  findMilestoneSkillConfig,
  type MilestoneSkillConfig,
  resolveEffectiveSkills,
} from './skill.ts';
import { getChildTasks, isTaskCompleted, type ScheduleTask, type TaskStatus } from './task.ts';

export type CopyRangePreset =
  | 'today_done'
  | 'today_active'
  | 'today_all'
  | 'schedule_done'
  | 'schedule_active';

export interface ShareFormatOptions {
  includeSubtasks?: boolean;
  includeDetails?: boolean;
  includeSkills?: boolean;
  locale?: 'zh-CN' | 'en' | 'ja';
}

export interface ShareSnapshotPayload {
  id?: string;
  title: string;
  subtitle?: string;
  createdAt: string;
  author?: string;
  tasks: ScheduleTask[];
  milestoneSkills?: MilestoneSkillConfig[];
  options?: {
    includeSubtasks?: boolean;
    includeDetails?: boolean;
    includeSkills?: boolean;
  };
}

function isSameLocalDay(isoString: string | null | undefined, todayIso: string): boolean {
  if (!isoString) return false;
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) {
    return isoString.startsWith(todayIso);
  }
  return formatLocalIsoDate(parsed) === todayIso;
}

/**
 * Select top-level tasks matching a quick copy/share preset within the given scoped tasks.
 */
export function selectTasksByCopyPreset(
  scopedTopLevelTasks: readonly ScheduleTask[],
  preset: CopyRangePreset,
  now: Date = new Date(),
): ScheduleTask[] {
  const todayIso = formatLocalIsoDate(now);
  const sorted = sortTasksForSchedule(scopedTopLevelTasks.filter((t) => !t.parentId));

  const isTodayDone = (task: ScheduleTask): boolean => {
    if (!isTaskCompleted(task)) return false;
    if (isSameLocalDay(task.completedAt, todayIso)) return true;
    const dlParts = extractLocalDateTimeParts(task.deadline);
    return dlParts.dateIso === todayIso;
  };

  const isTodayActive = (task: ScheduleTask): boolean => {
    if (isTaskCompleted(task)) return false;
    const dlParts = extractLocalDateTimeParts(task.deadline);
    // Include tasks due today or overdue (i.e. on today's plate)
    return dlParts.dateIso <= todayIso;
  };

  switch (preset) {
    case 'today_done':
      return sorted.filter(isTodayDone);
    case 'today_active':
      return sorted.filter(isTodayActive);
    case 'today_all':
      return sorted.filter((task) => isTodayDone(task) || isTodayActive(task));
    case 'schedule_done':
      return sorted.filter((task) => isTaskCompleted(task));
    case 'schedule_active':
      return sorted.filter((task) => !isTaskCompleted(task));
  }
}

/**
 * Collect selected root tasks plus all their first-class child subtasks (deduplicated).
 */
export function collectShareTaskBundle(
  selectedTasks: readonly ScheduleTask[],
  allTasks: readonly ScheduleTask[],
): { roots: ScheduleTask[]; bundle: ScheduleTask[] } {
  const selectedIds = new Set(selectedTasks.map((t) => t.id));
  const roots = selectedTasks.filter((t) => !t.parentId || !selectedIds.has(t.parentId));
  const seen = new Set<string>();
  const bundle: ScheduleTask[] = [];
  for (const root of roots) {
    if (!seen.has(root.id)) {
      seen.add(root.id);
      bundle.push(root);
    }
    const children = getChildTasks(allTasks, root.id);
    for (const child of children) {
      if (!seen.has(child.id)) {
        seen.add(child.id);
        bundle.push(child);
      }
    }
  }
  return { roots, bundle };
}

function getStatusText(status: TaskStatus, locale: 'zh-CN' | 'en' | 'ja'): string {
  if (locale === 'en') {
    if (status === 'done') return 'Done';
    if (status === 'in_progress') return 'In Progress';
    if (status === 'blocked') return 'Blocked';
    if (status === 'in_review') return 'In Review';
    return 'To Do';
  }
  if (locale === 'ja') {
    if (status === 'done') return '完了';
    if (status === 'in_progress') return '進行中';
    if (status === 'blocked') return 'ブロック中';
    if (status === 'in_review') return 'レビュー待ち';
    return '未着手';
  }
  if (status === 'done') return '已完成';
  if (status === 'in_progress') return '进行中';
  if (status === 'blocked') return '阻塞';
  if (status === 'in_review') return '待验收';
  return '待开始';
}

function getStatusEmoji(status: TaskStatus): string {
  if (status === 'done') return '✅';
  if (status === 'in_progress') return '🔄';
  if (status === 'blocked') return '⚠️';
  if (status === 'in_review') return '👀';
  return '⬜';
}

/**
 * Cleanly flatten Markdown details into readable plain text (strips `#`, `**`, backticks)
 * so chat apps (WeChat, Feishu, Slack, DingTalk) never show ugly raw Markdown headings.
 */
export function stripMarkdownForChat(raw: string): string {
  return raw
    .trim()
    .split('\n')
    .map((line) => {
      const heading = /^#{1,6}\s+(.*)$/.exec(line);
      if (heading?.[1]) {
        return `▸ ${heading[1].trim()}`;
      }
      return line
        .replace(/!\[([^\]]*)\]\([^)]+\)/g, (_, alt: string) => (alt ? `[图片: ${alt}]` : '[图片]'))
        .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/__([^_]+)__/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/^[-*]\s+\[x\]\s+/i, '✓ ')
        .replace(/^[-*]\s+\[\s\]\s+/, '◦ ')
        .replace(/^[-*]\s+/, '· ');
    })
    .join('\n')
    .trim();
}

/**
 * Demote any Markdown headings (`#`, `##`, ...) inside task details to bold lines
 * so copied Markdown never explodes with giant headings when pasted into docs.
 */
function demoteDetailHeadings(raw: string): string {
  return raw
    .trim()
    .split('\n')
    .map((line) => {
      const heading = /^#{1,6}\s+(.*)$/.exec(line);
      if (heading?.[1]) {
        return `**${heading[1].trim()}**`;
      }
      return line;
    })
    .join('\n')
    .trim();
}

function formatCompactDeadlineLabel(
  deadline: string,
  locale: 'zh-CN' | 'en' | 'ja',
  now: Date,
): string {
  return describeDeadline(deadline, now, locale).compactLabel;
}

/**
 * Format tasks as crisp, chat-friendly plain text with ZERO raw Markdown `#` / `**` / `` ` `` noise.
 * Ideal for WeChat, Feishu IM, DingTalk, Slack, and Email.
 */
export function formatSharePlainText(
  snapshot: Pick<ShareSnapshotPayload, 'title' | 'subtitle' | 'tasks' | 'milestoneSkills'>,
  options: ShareFormatOptions = {},
  now: Date = new Date(),
): string {
  const {
    includeSubtasks = true,
    includeDetails = true,
    includeSkills = false,
    locale = 'zh-CN',
  } = options;
  const allTasks = snapshot.tasks;
  const taskIds = new Set(allTasks.map((t) => t.id));
  const roots = allTasks.filter((t) => !t.parentId || !taskIds.has(t.parentId));
  const milestoneSkills = snapshot.milestoneSkills ?? [];

  const doneCount = roots.filter((t) => isTaskCompleted(t)).length;
  const headerMeta =
    roots.length > 1
      ? locale === 'en'
        ? ` (${doneCount}/${roots.length} done)`
        : locale === 'ja'
          ? `（完了 ${doneCount}/${roots.length}）`
          : `（完成 ${doneCount}/${roots.length}）`
      : '';

  const lines: string[] = [`【${snapshot.title}】${headerMeta}`];
  if (snapshot.subtitle?.trim()) {
    lines.push(snapshot.subtitle.trim());
  }

  if (roots.length === 0) {
    lines.push(
      locale === 'en'
        ? 'No tasks in this selection.'
        : locale === 'ja'
          ? '該当するタスクはありません。'
          : '当前范围内暂无任务。',
    );
    return lines.join('\n');
  }

  // Group by milestone only when there are multiple distinct milestones
  const milestoneGroups = new Map<
    string,
    { label: string; project?: string; tasks: ScheduleTask[] }
  >();
  for (const task of roots) {
    const wi = normalizeWorkItemName(task.workItem);
    const key = wi ? `${(task.project ?? '').toLowerCase()}::${wi.toLowerCase()}` : '__direct__';
    const existing = milestoneGroups.get(key);
    if (existing) {
      existing.tasks.push(task);
    } else {
      milestoneGroups.set(key, {
        label: wi ?? '',
        project: task.project,
        tasks: [task],
      });
    }
  }

  const useMilestoneGroups =
    milestoneGroups.size > 1 ||
    (milestoneGroups.size === 1 && !milestoneGroups.has('__direct__') && roots.length > 1);

  const renderRoot = (task: ScheduleTask) => {
    const emoji = getStatusEmoji(task.status);
    const metaParts: string[] = [];
    if (task.status !== 'done' && task.status !== 'todo') {
      metaParts.push(getStatusText(task.status, locale));
    }
    metaParts.push(formatCompactDeadlineLabel(task.deadline, locale, now));
    if (!useMilestoneGroups) {
      const scope = [task.project, task.workItem].filter(Boolean).join(' / ');
      if (scope) metaParts.push(scope);
    }
    const children = includeSubtasks ? getChildTasks(allTasks, task.id) : [];
    if (children.length > 0) {
      const childDone = children.filter((c) => isTaskCompleted(c)).length;
      metaParts.push(`${childDone}/${children.length}`);
    }
    const metaSuffix = metaParts.length > 0 ? `（${metaParts.join(' · ')}）` : '';
    lines.push(`${emoji} ${task.title}${metaSuffix}`);

    if (includeSkills) {
      const eff = resolveEffectiveSkills({ task, milestoneSkills });
      if (eff.skills.length > 0) {
        lines.push(`   ✦ Skills: ${eff.skills.map((s) => s.name).join(', ')}`);
      }
      if (eff.rules) {
        lines.push(`   ✦ Rules: ${eff.rules.replace(/\n+/g, ' / ')}`);
      }
    }

    if (includeDetails && task.details?.trim()) {
      const cleanDetails = stripMarkdownForChat(task.details);
      for (const detailLine of cleanDetails.split('\n')) {
        lines.push(`   ${detailLine}`);
      }
    }

    for (const child of children) {
      const childMark = isTaskCompleted(child) ? '✓' : child.status === 'in_progress' ? '▸' : '◦';
      const childStatus =
        child.status === 'in_progress' || child.status === 'blocked' || child.status === 'in_review'
          ? `（${getStatusText(child.status, locale)}）`
          : '';
      lines.push(`   ${childMark} ${child.title}${childStatus}`);
      if (includeDetails && child.details?.trim()) {
        const cleanChildDetails = stripMarkdownForChat(child.details);
        for (const detailLine of cleanChildDetails.split('\n')) {
          lines.push(`     ${detailLine}`);
        }
      }
    }
  };

  if (useMilestoneGroups) {
    for (const [key, group] of milestoneGroups) {
      lines.push('');
      const groupDone = group.tasks.filter((t) => isTaskCompleted(t)).length;
      const groupTitle =
        key === '__direct__'
          ? locale === 'en'
            ? 'Direct Tasks'
            : locale === 'ja'
              ? 'その他'
              : '未归属里程碑'
          : group.label;
      lines.push(`▸ ${groupTitle}（${groupDone}/${group.tasks.length}）`);
      if (includeSkills && key !== '__direct__') {
        const cfg = findMilestoneSkillConfig(milestoneSkills, group.project, group.label);
        if (cfg?.skills.length) {
          lines.push(`  ✦ Skills: ${cfg.skills.map((s) => s.name).join(', ')}`);
        }
        if (cfg?.rules) {
          lines.push(`  ✦ Rules: ${cfg.rules.replace(/\n+/g, ' / ')}`);
        }
      }
      for (const task of group.tasks) {
        renderRoot(task);
      }
    }
  } else {
    lines.push('');
    for (const task of roots) {
      renderRoot(task);
    }
  }

  return lines.join('\n');
}

/**
 * Format tasks as compact, doc-friendly Markdown WITHOUT giant `#` / `##` headings.
 * Uses bold section labels and clean nested checklists so Notion / Feishu Docs / GitHub render cleanly.
 */
export function formatShareCleanMarkdown(
  snapshot: Pick<ShareSnapshotPayload, 'title' | 'subtitle' | 'tasks' | 'milestoneSkills'>,
  options: ShareFormatOptions = {},
  now: Date = new Date(),
): string {
  const {
    includeSubtasks = true,
    includeDetails = true,
    includeSkills = false,
    locale = 'zh-CN',
  } = options;
  const allTasks = snapshot.tasks;
  const taskIds = new Set(allTasks.map((t) => t.id));
  const roots = allTasks.filter((t) => !t.parentId || !taskIds.has(t.parentId));
  const milestoneSkills = snapshot.milestoneSkills ?? [];

  const doneCount = roots.filter((t) => isTaskCompleted(t)).length;
  const summary = roots.length > 1 ? ` (${doneCount}/${roots.length})` : '';
  const lines: string[] = [`**${snapshot.title}**${summary}`];
  if (snapshot.subtitle?.trim()) {
    lines.push(`_${snapshot.subtitle.trim()}_`);
  }

  const renderTask = (task: ScheduleTask, includeScope: boolean) => {
    const check = isTaskCompleted(task) ? 'x' : ' ';
    const badges: string[] = [];
    if (task.status === 'in_progress' || task.status === 'blocked' || task.status === 'in_review') {
      badges.push(getStatusText(task.status, locale));
    }
    if (includeScope) {
      const scope = [task.project, task.workItem].filter(Boolean).join(' / ');
      if (scope) badges.push(scope);
    }
    badges.push(formatCompactDeadlineLabel(task.deadline, locale, now));
    const badgeStr = badges.length > 0 ? ` — ${badges.join(' · ')}` : '';
    lines.push(`- [${check}] **${task.title}**${badgeStr}`);

    if (includeSkills) {
      const eff = resolveEffectiveSkills({ task, milestoneSkills });
      if (eff.skills.length > 0) {
        lines.push(`  - Skills: ${eff.skills.map((s) => `\`${s.name}\``).join(', ')}`);
      }
      if (eff.rules) {
        lines.push(`  - Rules: ${eff.rules.replace(/\n+/g, ' / ')}`);
      }
    }

    if (includeDetails && task.details?.trim()) {
      const safeMd = demoteDetailHeadings(task.details);
      for (const detailLine of safeMd.split('\n')) {
        lines.push(`  ${detailLine}`);
      }
    }

    if (includeSubtasks) {
      const children = getChildTasks(allTasks, task.id);
      for (const child of children) {
        const cCheck = isTaskCompleted(child) ? 'x' : ' ';
        const cState =
          child.status === 'in_progress' ||
          child.status === 'blocked' ||
          child.status === 'in_review'
            ? ` (${getStatusText(child.status, locale)})`
            : '';
        lines.push(`  - [${cCheck}] ${child.title}${cState}`);
        if (includeDetails && child.details?.trim()) {
          const safeChildMd = demoteDetailHeadings(child.details);
          for (const detailLine of safeChildMd.split('\n')) {
            lines.push(`    ${detailLine}`);
          }
        }
      }
    }
  };

  lines.push('');
  for (const task of roots) {
    renderTask(task, true);
  }

  return lines.join('\n');
}

/**
 * Format tasks (and optionally their child subtasks) as pure plain-text title lines
 * (zero Markdown checkboxes, zero status/deadline metadata).
 */
export function formatSharePlainTitles(
  snapshot: Pick<ShareSnapshotPayload, 'tasks'>,
  options: { includeSubtasks?: boolean } = {},
): string {
  const { includeSubtasks = false } = options;
  const allTasks = snapshot.tasks;
  const taskIds = new Set(allTasks.map((t) => t.id));
  const roots = allTasks.filter((t) => !t.parentId || !taskIds.has(t.parentId));
  const lines: string[] = [];

  for (const root of roots) {
    const title = root.title.trim();
    if (!title) continue;
    lines.push(title);

    if (includeSubtasks) {
      const children = getChildTasks(allTasks, root.id);
      for (const child of children) {
        const childTitle = child.title.trim();
        if (!childTitle) continue;
        lines.push(`  ${childTitle}`);
      }
    }
  }

  return lines.join('\n');
}

/**
 * Format tasks (and optionally their child subtasks) as clean Markdown checkboxes
 * with titles only (`- [ ] Title` / `- [x] Title`, subtasks indented by 2 spaces).
 */
export function formatShareTitlesOnly(
  snapshot: Pick<ShareSnapshotPayload, 'tasks'>,
  options: { includeSubtasks?: boolean } = {},
): string {
  const { includeSubtasks = true } = options;
  const allTasks = snapshot.tasks;
  const taskIds = new Set(allTasks.map((t) => t.id));
  const roots = allTasks.filter((t) => !t.parentId || !taskIds.has(t.parentId));
  const lines: string[] = [];

  for (const root of roots) {
    const title = root.title.trim();
    if (!title) continue;
    const check = isTaskCompleted(root) ? 'x' : ' ';
    lines.push(`- [${check}] ${title}`);

    if (includeSubtasks) {
      const children = getChildTasks(allTasks, root.id);
      for (const child of children) {
        const childTitle = child.title.trim();
        if (!childTitle) continue;
        const childCheck = isTaskCompleted(child) ? 'x' : ' ';
        lines.push(`  - [${childCheck}] ${childTitle}`);
      }
    }
  }

  return lines.join('\n');
}
