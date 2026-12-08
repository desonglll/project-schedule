import {
  extractLocalDateTimeParts,
  formatLocalIsoDate,
  isValidDeadline,
  normalizeDeadlineInput,
} from './deadline.ts';
import { normalizeQueueOrders, partitionScheduleTasks } from './scheduleSort.ts';
import {
  type ActiveTaskStatus,
  createSubtask,
  createTaskId,
  getChildTasks,
  isImageAttachment,
  type ScheduleTask,
  sanitizeAttachmentFileName,
  type TaskAttachment,
  type TaskStatus,
  type TaskSubtask,
} from './task.ts';

export interface ExportedAttachmentEntry {
  /** Relative path inside exported folder/zip, e.g. "attachments/diagram.png" */
  exportRelPath: string;
  fileName: string;
  attachment: TaskAttachment;
}

export interface MarkdownExportBundle {
  markdown: string;
  attachments: ExportedAttachmentEntry[];
}

function formatDeadlineToken(deadline: string): string {
  const parts = extractLocalDateTimeParts(deadline);
  return parts.hasTime && parts.timeLabel ? `${parts.dateIso} ${parts.timeLabel}` : parts.dateIso;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function allocateUniqueFileName(rawName: string, usedNames: Set<string>): string {
  const safe = sanitizeAttachmentFileName(rawName);
  if (!usedNames.has(safe)) {
    usedNames.add(safe);
    return safe;
  }
  const dotIdx = safe.lastIndexOf('.');
  const stem = dotIdx > 0 ? safe.slice(0, dotIdx) : safe;
  const ext = dotIdx > 0 ? safe.slice(dotIdx) : '';
  let counter = 2;
  while (usedNames.has(`${stem}-${counter}${ext}`)) {
    counter += 1;
  }
  const unique = `${stem}-${counter}${ext}`;
  usedNames.add(unique);
  return unique;
}

function statusCheckboxChar(status: TaskStatus): string {
  if (status === 'done') return 'x';
  if (status === 'in_progress') return '~';
  if (status === 'blocked') return '!';
  if (status === 'in_review') return '?';
  return ' ';
}

function renderTaskMarkdownBlock(
  task: ScheduleTask,
  attachmentPathMap: Map<string, string>,
  childTasks: readonly ScheduleTask[] = [],
): string {
  const check = statusCheckboxChar(task.status);
  const metaTags: string[] = [];
  if (task.status !== 'done' && task.queueOrder !== null) {
    metaTags.push(`\`#${task.queueOrder + 1}\``);
  }
  if (task.status === 'in_progress' || task.status === 'blocked' || task.status === 'in_review') {
    metaTags.push(`\`${task.status}\``);
  }
  const prefix = metaTags.length > 0 ? `${metaTags.join(' ')} ` : '';
  const deadlineTag = `\`@${formatDeadlineToken(task.deadline)}\``;
  const lines: string[] = [`- [${check}] ${prefix}**${task.title}** ${deadlineTag}`];

  if (childTasks.length > 0) {
    for (const child of childTasks) {
      const childCheck = statusCheckboxChar(child.status);
      const childStatusTag =
        child.status === 'in_progress' || child.status === 'blocked' || child.status === 'in_review'
          ? `\`${child.status}\` `
          : '';
      lines.push(`  - [${childCheck}] ${childStatusTag}${child.title}`);
      if (child.details?.trim()) {
        for (const dLine of child.details.trim().split('\n')) {
          lines.push(dLine.length > 0 ? `    ${dLine}` : '');
        }
      }
    }
  } else if (task.subtasks && task.subtasks.length > 0) {
    for (const sub of task.subtasks) {
      lines.push(`  - [${sub.completed ? 'x' : ' '}] ${sub.title}`);
    }
  }

  const referencedPaths = new Set<string>();
  let detailsMd = task.details?.trim() ?? '';

  if (detailsMd && task.attachments && task.attachments.length > 0) {
    for (const att of task.attachments) {
      const relPath = attachmentPathMap.get(att.id);
      if (!relPath) {
        continue;
      }
      const candidates = [att.url, att.dataUrl, att.storageFileName].filter(
        (v): v is string => typeof v === 'string' && v.length > 0,
      );
      for (const candidate of candidates) {
        if (detailsMd.includes(candidate)) {
          detailsMd = detailsMd.replace(new RegExp(escapeRegExp(candidate), 'g'), `./${relPath}`);
          referencedPaths.add(relPath);
        }
      }
    }
  }

  if (detailsMd) {
    for (const detailLine of detailsMd.split('\n')) {
      lines.push(detailLine.length > 0 ? `  ${detailLine}` : '');
    }
  }

  if (task.attachments && task.attachments.length > 0) {
    for (const att of task.attachments) {
      const relPath = attachmentPathMap.get(att.id);
      if (!relPath || referencedPaths.has(relPath)) {
        continue;
      }
      if (isImageAttachment(att)) {
        lines.push(`  ![${att.name}](./${relPath})`);
      } else {
        lines.push(`  - [${att.name}](./${relPath})`);
      }
    }
  }

  return lines.join('\n');
}

export function buildMarkdownExportBundle(
  tasks: readonly ScheduleTask[],
  now: Date = new Date(),
): MarkdownExportBundle {
  const topLevel = tasks.filter((t) => !t.parentId);
  const { queued, scheduled, completed } = partitionScheduleTasks(topLevel);
  const usedNames = new Set<string>();
  const attachmentPathMap = new Map<string, string>();
  const exportedAttachments: ExportedAttachmentEntry[] = [];

  for (const task of tasks) {
    for (const att of task.attachments ?? []) {
      if (attachmentPathMap.has(att.id)) {
        continue;
      }
      const fileName = allocateUniqueFileName(att.name, usedNames);
      const exportRelPath = `attachments/${fileName}`;
      attachmentPathMap.set(att.id, exportRelPath);
      exportedAttachments.push({ exportRelPath, fileName, attachment: att });
    }
  }

  const sections: string[] = [
    '# Project Schedule',
    '',
    `> Exported: ${formatLocalIsoDate(now)} · Total: ${topLevel.length} tasks`,
  ];

  const appendSection = (heading: string, group: ScheduleTask[]) => {
    if (group.length === 0) {
      return;
    }
    sections.push('', `## ${heading}`, '');
    for (const task of group) {
      const children = getChildTasks(tasks, task.id);
      sections.push(renderTaskMarkdownBlock(task, attachmentPathMap, children));
    }
  };

  appendSection('Priority Queue', queued);
  appendSection('Scheduled', scheduled);
  appendSection('Completed', completed);

  return {
    markdown: `${sections.join('\n')}\n`,
    attachments: exportedAttachments,
  };
}

interface ParsedItemDraft {
  rawHeader: string;
  checkbox: string | null;
  sectionHint: 'queue' | 'scheduled' | 'completed' | null;
  detailLines: string[];
}

function extractDeadlineFromLine(line: string, now: Date): { cleaned: string; deadline: string } {
  let working = line;

  // 1. Backticked `@YYYY-MM-DD HH:mm`, `@YYYY-MM-DD`, `@+2h`, `@+3d`
  const backtickAt = /`@([^`]+)`/.exec(working);
  if (backtickAt?.[1]) {
    const candidate = backtickAt[1].trim();
    if (isValidDeadline(candidate) || /^\+\d+(?:\.\d+)?[mhdw]$/i.test(candidate)) {
      working = working.replace(backtickAt[0], '').trim();
      return { cleaned: working, deadline: normalizeDeadlineInput(candidate, now) };
    }
  }

  // 2. Plain `@2026-12-10 18:00`, `@2026-12-10T18:00`, `@2026-12-10`, `@+2h`
  const plainAt =
    /(?:^|\s)@(\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:?\d{2})?)?|\+\d+(?:\.\d+)?[mhdw])(?=\s|$)/i.exec(
      working,
    );
  if (plainAt?.[1]) {
    working = working.replace(plainAt[0], ' ').trim();
    return { cleaned: working, deadline: normalizeDeadlineInput(plainAt[1], now) };
  }

  // 3. Parenthesized or labeled due date: (due: 2026-12-10), 截止: 2026-12-10 18:00
  const dueLabel =
    /(?:\(|\[)?(?:due|deadline|截止(?:时间|日期)?)\s*[:：]\s*(\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2})?)(?:\)|\])?/i.exec(
      working,
    );
  if (dueLabel?.[1]) {
    working = working.replace(dueLabel[0], '').trim();
    return { cleaned: working, deadline: normalizeDeadlineInput(dueLabel[1], now) };
  }

  return { cleaned: working, deadline: formatLocalIsoDate(now) };
}

function finalizeDraftToTask(
  draft: ParsedItemDraft,
  now: Date,
  nowIso: string,
): ScheduleTask | null {
  let text = draft.rawHeader.trim();
  if (!text) {
    return null;
  }

  // Detect status
  let status: TaskStatus = 'todo';
  if (draft.checkbox === 'x' || draft.checkbox === 'X' || draft.sectionHint === 'completed') {
    status = 'done';
  } else if (draft.checkbox === '~') {
    status = 'in_progress';
  } else if (draft.checkbox === '!') {
    status = 'blocked';
  } else if (draft.checkbox === '?') {
    status = 'in_review';
  }

  if (/`in_progress`|\[in_progress\]|\[进行中\]|\[WIP\]/i.test(text)) {
    if (status !== 'done') {
      status = 'in_progress';
    }
    text = text.replace(/`in_progress`|\[in_progress\]|\[进行中\]|\[WIP\]/gi, '').trim();
  } else if (/`blocked`|\[blocked\]|\[阻塞\]/i.test(text)) {
    if (status !== 'done') {
      status = 'blocked';
    }
    text = text.replace(/`blocked`|\[blocked\]|\[阻塞\]/gi, '').trim();
  } else if (/`in_review`|\[in_review\]|\[待验收\]/i.test(text)) {
    if (status !== 'done') {
      status = 'in_review';
    }
    text = text.replace(/`in_review`|\[in_review\]|\[待验收\]/gi, '').trim();
  }

  // Detect queue rank
  let queueOrder: number | null = null;
  const rankMatch = /`#(\d+)`|(?:^|\s)#(\d+)(?=\s|$)|\[P(\d+)\]|\[(?:插队|jump)\]/i.exec(text);
  if (rankMatch) {
    const rawNum = rankMatch[1] ?? rankMatch[2] ?? rankMatch[3];
    queueOrder = rawNum ? Math.max(0, Number(rawNum) - 1) : 0;
    text = text.replace(rankMatch[0], ' ').trim();
  } else if (draft.sectionHint === 'queue') {
    queueOrder = 999;
  }

  // Extract deadline
  const { cleaned, deadline } = extractDeadlineFromLine(text, now);
  text = cleaned.replace(/\s{2,}/g, ' ').trim();

  // Strip surrounding **bold** wrapper if whole title is bolded
  if (/^\*\*(.+)\*\*$/.test(text)) {
    text = text.slice(2, -2).trim();
  }
  if (!text) {
    return null;
  }

  // Separate indented checklist items into structured subtasks; remaining lines become Markdown details
  const subtasks: TaskSubtask[] = [];
  const noteLines: string[] = [];
  for (const rawLine of draft.detailLines) {
    const dedented = rawLine.replace(/^(?: {2}|\t)/, '');
    const subMatch = /^[-*+]\s+\[([ xX])\]\s+(.+)$/.exec(dedented);
    if (subMatch?.[2]) {
      const sub = createSubtask(subMatch[2], nowIso);
      sub.completed = (subMatch[1] ?? ' ').toLowerCase() === 'x';
      subtasks.push(sub);
    } else {
      noteLines.push(dedented);
    }
  }
  const rawDetails = noteLines.join('\n').trim();

  const previousActiveStatus: ActiveTaskStatus = status === 'in_progress' ? 'in_progress' : 'todo';

  return {
    id: createTaskId(),
    title: text,
    deadline,
    status,
    previousActiveStatus,
    queueOrder: status === 'done' ? null : queueOrder,
    ...(rawDetails ? { details: rawDetails } : {}),
    ...(subtasks.length > 0 ? { subtasks } : {}),
    createdAt: nowIso,
    updatedAt: nowIso,
    completedAt: status === 'done' ? nowIso : null,
  };
}

/**
 * Parses pasted Markdown (exported schedules, Notion/Obsidian/GitHub checklists, or plain bullet lists)
 * into normalized ScheduleTask objects, preserving indented Markdown details.
 */
export function parseScheduleFromMarkdown(
  rawMarkdown: string,
  now: Date = new Date(),
): ScheduleTask[] {
  const normalized = rawMarkdown.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const drafts: ParsedItemDraft[] = [];
  let sectionHint: 'queue' | 'scheduled' | 'completed' | null = null;
  let current: ParsedItemDraft | null = null;

  for (const line of lines) {
    // Section headings reset current item & provide optional queue/completed hint
    const headingMatch = /^#{1,6}\s+(.+)$/.exec(line);
    if (headingMatch) {
      if (current) {
        drafts.push(current);
        current = null;
      }
      const h = (headingMatch[1] ?? '').toLowerCase();
      if (/priority|queue|插队|優先/.test(h)) {
        sectionHint = 'queue';
      } else if (/completed|done|已完成|完了/.test(h)) {
        sectionHint = 'completed';
      } else if (/scheduled|todo|排期|締切/.test(h)) {
        sectionHint = 'scheduled';
      }
      continue;
    }

    // Top-level task line (unindented bullet or numbered list)
    const topCheckbox = /^[-*+]\s+\[([ xX~])\]\s+(.+)$/.exec(line);
    if (topCheckbox) {
      if (current) {
        drafts.push(current);
      }
      current = {
        rawHeader: topCheckbox[2] ?? '',
        checkbox: topCheckbox[1] ?? ' ',
        sectionHint,
        detailLines: [],
      };
      continue;
    }

    const topBullet = /^(?:[-*+]|\d+\.)\s+(.+)$/.exec(line);
    if (topBullet) {
      if (current) {
        drafts.push(current);
      }
      current = {
        rawHeader: topBullet[1] ?? '',
        checkbox: null,
        sectionHint,
        detailLines: [],
      };
      continue;
    }

    // Indented continuation belongs to current task's Markdown details
    if (
      current &&
      (/^(?: {2,}|\t)/.test(line) || (line.trim() === '' && current.detailLines.length > 0))
    ) {
      current.detailLines.push(line);
    }
  }

  if (current) {
    drafts.push(current);
  }

  const nowIso = now.toISOString();
  const tasks: ScheduleTask[] = [];
  for (const draft of drafts) {
    const task = finalizeDraftToTask(draft, now, nowIso);
    if (task) {
      tasks.push(task);
    }
  }

  return normalizeQueueOrders(tasks);
}
