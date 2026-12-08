import { extractLocalDateTimeParts } from './deadline.ts';
import { compareNaturalNames, normalizeProjectName, normalizeWorkItemName } from './project.ts';
import {
  findMilestoneSkillConfig,
  type MilestoneSkillConfig,
  resolveEffectiveSkills,
} from './skill.ts';
import { createTaskId, getChildTasks, type ScheduleTask, type TaskStatus } from './task.ts';

function statusCheckbox(status: TaskStatus): string {
  if (status === 'done') return 'x';
  if (status === 'in_progress') return '~';
  if (status === 'blocked') return '!';
  if (status === 'in_review') return '?';
  return ' ';
}

function formatDeadline(deadline: string): string {
  const parts = extractLocalDateTimeParts(deadline);
  return parts.hasTime && parts.timeLabel ? `${parts.dateIso} ${parts.timeLabel}` : parts.dateIso;
}

function indentLines(text: string, prefix: string): string {
  return text
    .trim()
    .split('\n')
    .map((line) => `${prefix}${line}`)
    .join('\n');
}

function formatSkillSummaryLine(
  skills: ReadonlyArray<{ name: string; path?: string; note?: string }>,
  rules?: string,
): string[] {
  const lines: string[] = [];
  if (skills.length > 0) {
    const names = skills
      .map((s) => (s.path ? `\`${s.name}\` (${s.path})` : `\`${s.name}\``))
      .join(', ');
    lines.push(`> **Skills**: ${names}`);
  }
  if (rules?.trim()) {
    const ruleLines = rules.trim().split('\n');
    lines.push(`> **Rules**: ${ruleLines[0] ?? ''}`);
    for (const extra of ruleLines.slice(1)) {
      lines.push(`> ${extra}`);
    }
  }
  return lines;
}

export function formatTaskAsMarkdown(
  task: ScheduleTask,
  allTasks: readonly ScheduleTask[],
  options: {
    milestoneSkills?: readonly MilestoneSkillConfig[];
    includeScope?: boolean;
    includeMilestoneSkills?: boolean;
  } = {},
): string {
  const { milestoneSkills = [], includeScope = true, includeMilestoneSkills = false } = options;
  const check = statusCheckbox(task.status);
  const tags: string[] = [];
  if (task.status !== 'done' && task.queueOrder !== null) {
    tags.push(`#${task.queueOrder + 1}`);
  }
  if (task.status === 'in_progress' || task.status === 'blocked' || task.status === 'in_review') {
    tags.push(task.status);
  }
  if (includeScope) {
    const scope = [task.project, task.workItem].filter(Boolean).join(' / ');
    if (scope) tags.push(scope);
  }
  const tagPrefix = tags.length > 0 ? `${tags.map((tag) => `\`${tag}\``).join(' ')} ` : '';
  const lines: string[] = [
    `- [${check}] ${tagPrefix}**${task.title}** \`@${formatDeadline(task.deadline)}\``,
  ];

  if (includeMilestoneSkills) {
    const parentTask = task.parentId ? allTasks.find((t) => t.id === task.parentId) : undefined;
    const eff = resolveEffectiveSkills({ task, parentTask, milestoneSkills });
    const skillLines = formatSkillSummaryLine(eff.skills, eff.rules);
    for (const sl of skillLines) {
      lines.push(`  ${sl}`);
    }
  } else if (task.skills?.length || task.skillRules) {
    const skillLines = formatSkillSummaryLine(task.skills ?? [], task.skillRules);
    for (const sl of skillLines) {
      lines.push(`  ${sl}`);
    }
  }

  if (task.details?.trim()) {
    lines.push(indentLines(task.details, '  '));
  }
  if (task.plan?.trim()) {
    lines.push('  **Plan:**');
    lines.push(indentLines(task.plan, '  '));
  }

  const children = getChildTasks(allTasks, task.id);
  for (const child of children) {
    const childCheck = statusCheckbox(child.status);
    const childTag =
      child.status === 'in_progress' || child.status === 'blocked' || child.status === 'in_review'
        ? `\`${child.status}\` `
        : '';
    lines.push(
      `  - [${childCheck}] ${childTag}${child.title} \`@${formatDeadline(child.deadline)}\``,
    );
    if (child.details?.trim()) {
      lines.push(indentLines(child.details, '    '));
    }
  }

  return lines.join('\n');
}

export function formatTasksAsMarkdown(
  selectedTasks: readonly ScheduleTask[],
  allTasks: readonly ScheduleTask[],
  milestoneSkills: readonly MilestoneSkillConfig[] = [],
): string {
  const selectedIds = new Set(selectedTasks.map((t) => t.id));
  // Avoid duplicating a child task if its parent is also selected (parent block already prints children)
  const roots = selectedTasks.filter((t) => !t.parentId || !selectedIds.has(t.parentId));
  return roots
    .map((task) =>
      formatTaskAsMarkdown(task, allTasks, {
        milestoneSkills,
        includeScope: true,
        includeMilestoneSkills: roots.length === 1,
      }),
    )
    .join('\n\n');
}

export function formatMilestoneAsMarkdown(input: {
  project?: string;
  workItem: string;
  tasks: readonly ScheduleTask[];
  allTasks: readonly ScheduleTask[];
  milestoneSkills?: readonly MilestoneSkillConfig[];
}): string {
  const { project, workItem, tasks, allTasks, milestoneSkills = [] } = input;
  const heading = project ? `## ${project} / ${workItem}` : `## ${workItem}`;
  const done = tasks.filter((t) => t.status === 'done').length;
  const lines: string[] = [`${heading} (${done}/${tasks.length})`];

  const skillCfg = findMilestoneSkillConfig(milestoneSkills, project, workItem);
  if (skillCfg) {
    const skillLines = formatSkillSummaryLine(skillCfg.skills, skillCfg.rules);
    if (skillLines.length > 0) {
      lines.push('', ...skillLines);
    }
  }

  if (tasks.length > 0) {
    lines.push('');
    for (const task of tasks) {
      lines.push(
        formatTaskAsMarkdown(task, allTasks, {
          milestoneSkills,
          includeScope: false,
        }),
      );
    }
  }

  return lines.join('\n');
}

export function formatProjectAsMarkdown(input: {
  project: string;
  tasks: readonly ScheduleTask[];
  allTasks: readonly ScheduleTask[];
  milestoneSkills?: readonly MilestoneSkillConfig[];
  directSectionLabel?: string;
}): string {
  const {
    project,
    tasks,
    allTasks,
    milestoneSkills = [],
    directSectionLabel = 'Direct Tasks',
  } = input;
  const topTasks = tasks.filter((t) => !t.parentId);
  const done = topTasks.filter((t) => t.status === 'done').length;
  const sections: string[] = [`# ${project} (${done}/${topTasks.length})`];

  const byMilestone = new Map<string, { name: string; tasks: ScheduleTask[] }>();
  const direct: ScheduleTask[] = [];
  for (const task of topTasks) {
    const wi = normalizeWorkItemName(task.workItem);
    if (!wi) {
      direct.push(task);
      continue;
    }
    const key = wi.toLowerCase();
    const entry = byMilestone.get(key) ?? { name: wi, tasks: [] };
    entry.tasks.push(task);
    byMilestone.set(key, entry);
  }

  const orderedMilestones = [...byMilestone.values()].sort((a, b) =>
    compareNaturalNames(a.name, b.name),
  );
  for (const group of orderedMilestones) {
    sections.push(
      formatMilestoneAsMarkdown({
        project,
        workItem: group.name,
        tasks: group.tasks,
        allTasks,
        milestoneSkills,
      }),
    );
  }

  if (direct.length > 0) {
    const directLines = [
      `## ${directSectionLabel}`,
      '',
      ...direct.map((task) =>
        formatTaskAsMarkdown(task, allTasks, {
          milestoneSkills,
          includeScope: false,
        }),
      ),
    ];
    sections.push(directLines.join('\n'));
  }

  return sections.join('\n\n');
}

export function allocateUniqueCopyName(
  baseName: string,
  existingNames: readonly string[],
  suffixWord: string = '副本',
): string {
  const lowerSet = new Set(existingNames.map((n) => n.trim().toLowerCase()));
  const trimmed = baseName.trim();
  const firstCandidate = `${trimmed} (${suffixWord})`;
  if (!lowerSet.has(firstCandidate.toLowerCase())) {
    return firstCandidate;
  }
  let counter = 2;
  while (lowerSet.has(`${trimmed} (${suffixWord} ${counter})`.toLowerCase())) {
    counter += 1;
  }
  return `${trimmed} (${suffixWord} ${counter})`;
}

export function cloneTasksWithChildren(input: {
  sourceTasks: readonly ScheduleTask[];
  allTasks: readonly ScheduleTask[];
  nowIso?: string;
  projectOverride?: string;
  workItemOverride?: string;
  titleSuffix?: string;
}): ScheduleTask[] {
  const {
    sourceTasks,
    allTasks,
    nowIso = new Date().toISOString(),
    projectOverride,
    workItemOverride,
    titleSuffix,
  } = input;

  const selectedIds = new Set(sourceTasks.map((t) => t.id));
  const roots = sourceTasks.filter((t) => !t.parentId || !selectedIds.has(t.parentId));
  const cloned: ScheduleTask[] = [];
  const nextProject =
    projectOverride !== undefined ? normalizeProjectName(projectOverride) : undefined;
  const nextWorkItem =
    workItemOverride !== undefined ? normalizeWorkItemName(workItemOverride) : undefined;

  let offsetMs = 0;
  const baseMs = Date.parse(nowIso) || Date.now();
  const stamp = () => {
    const iso = new Date(baseMs + offsetMs).toISOString();
    offsetMs += 1;
    return iso;
  };

  for (const root of roots) {
    const newRootId = createTaskId();
    const ts = stamp();
    const resolvedProject = projectOverride !== undefined ? nextProject : root.project;
    const resolvedWorkItem = workItemOverride !== undefined ? nextWorkItem : root.workItem;
    const clonedRoot: ScheduleTask = {
      ...root,
      id: newRootId,
      title: titleSuffix ? `${root.title} ${titleSuffix}` : root.title,
      queueOrder: null,
      createdAt: ts,
      updatedAt: ts,
      ...(resolvedProject !== undefined ? { project: resolvedProject } : {}),
      ...(resolvedWorkItem !== undefined ? { workItem: resolvedWorkItem } : {}),
      ...(root.skills ? { skills: root.skills.map((s) => ({ ...s })) } : {}),
      ...(root.attachments ? { attachments: root.attachments.map((a) => ({ ...a })) } : {}),
    };
    if (resolvedProject === undefined) delete clonedRoot.project;
    if (resolvedWorkItem === undefined) delete clonedRoot.workItem;
    cloned.push(clonedRoot);

    const children = getChildTasks(allTasks, root.id);
    for (const child of children) {
      const childTs = stamp();
      const clonedChild: ScheduleTask = {
        ...child,
        id: createTaskId(),
        parentId: newRootId,
        queueOrder: null,
        createdAt: childTs,
        updatedAt: childTs,
        ...(resolvedProject !== undefined ? { project: resolvedProject } : {}),
        ...(resolvedWorkItem !== undefined ? { workItem: resolvedWorkItem } : {}),
        ...(child.skills ? { skills: child.skills.map((s) => ({ ...s })) } : {}),
        ...(child.attachments ? { attachments: child.attachments.map((a) => ({ ...a })) } : {}),
      };
      if (resolvedProject === undefined) delete clonedChild.project;
      if (resolvedWorkItem === undefined) delete clonedChild.workItem;
      cloned.push(clonedChild);
    }
  }

  return cloned;
}
