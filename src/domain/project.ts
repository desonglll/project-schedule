import type { ScheduleTask } from './task.ts';

export interface ProjectColorSpec {
  id: string;
  dot: string;
  bg: string;
  fg: string;
}

const DEFAULT_PROJECT_COLOR: ProjectColorSpec = {
  id: 'indigo',
  dot: '#6366f1',
  bg: 'var(--color-proj-indigo-bg, rgba(99, 102, 241, 0.11))',
  fg: 'var(--color-proj-indigo-fg, #4f46e5)',
};

/** Restrained, Linear-inspired dot & tint palette for project groups (light & dark aware). */
export const PROJECT_COLORS: readonly ProjectColorSpec[] = [
  DEFAULT_PROJECT_COLOR,
  {
    id: 'emerald',
    dot: '#10b981',
    bg: 'var(--color-proj-emerald-bg, rgba(16, 185, 129, 0.12))',
    fg: 'var(--color-proj-emerald-fg, #059669)',
  },
  {
    id: 'amber',
    dot: '#f59e0b',
    bg: 'var(--color-proj-amber-bg, rgba(245, 158, 11, 0.13))',
    fg: 'var(--color-proj-amber-fg, #b45309)',
  },
  {
    id: 'rose',
    dot: '#f43f5e',
    bg: 'var(--color-proj-rose-bg, rgba(244, 63, 94, 0.11))',
    fg: 'var(--color-proj-rose-fg, #e11d48)',
  },
  {
    id: 'sky',
    dot: '#0ea5e9',
    bg: 'var(--color-proj-sky-bg, rgba(14, 165, 233, 0.12))',
    fg: 'var(--color-proj-sky-fg, #0284c7)',
  },
  {
    id: 'violet',
    dot: '#8b5cf6',
    bg: 'var(--color-proj-violet-bg, rgba(139, 92, 246, 0.12))',
    fg: 'var(--color-proj-violet-fg, #7c3aed)',
  },
  {
    id: 'teal',
    dot: '#14b8a6',
    bg: 'var(--color-proj-teal-bg, rgba(20, 184, 166, 0.12))',
    fg: 'var(--color-proj-teal-fg, #0d9488)',
  },
  {
    id: 'orange',
    dot: '#f97316',
    bg: 'var(--color-proj-orange-bg, rgba(249, 115, 22, 0.12))',
    fg: 'var(--color-proj-orange-fg, #c2410c)',
  },
];

export const UNASSIGNED_PROJECT_FILTER = '__none__';
export const UNASSIGNED_WORK_ITEM_FILTER = '__none__';

const naturalNameCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

/**
 * Natural human-friendly sorting for project & milestone names so that
 * `M2` precedes `M10`, `M9` precedes `M10`, `v1.9` precedes `v1.10`, etc.
 */
export function compareNaturalNames(a: string, b: string): number {
  return naturalNameCollator.compare(a, b);
}

export function normalizeProjectName(value: string | null | undefined): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const cleaned = value.trim().replace(/\s+/g, ' ');
  return cleaned.length > 0 ? cleaned.slice(0, 48) : undefined;
}

export function normalizeWorkItemName(value: string | null | undefined): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const cleaned = value.trim().replace(/\s+/g, ' ');
  return cleaned.length > 0 ? cleaned.slice(0, 60) : undefined;
}

export function getProjectColor(projectName: string, overrideColorId?: string): ProjectColorSpec {
  if (overrideColorId) {
    const matched = PROJECT_COLORS.find((c) => c.id === overrideColorId);
    if (matched) {
      return matched;
    }
  }
  let hash = 0;
  const key = projectName.toLowerCase();
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return PROJECT_COLORS[hash % PROJECT_COLORS.length] ?? DEFAULT_PROJECT_COLOR;
}

export interface ProjectSummary {
  name: string;
  total: number;
  active: number;
  done: number;
}

export function summarizeProjects(tasks: readonly ScheduleTask[]): ProjectSummary[] {
  const map = new Map<string, ProjectSummary>();
  for (const task of tasks) {
    const name = normalizeProjectName(task.project);
    if (!name) {
      continue;
    }
    const key = name.toLowerCase();
    const entry = map.get(key) ?? { name, total: 0, active: 0, done: 0 };
    entry.total += 1;
    if (task.status === 'done') {
      entry.done += 1;
    } else {
      entry.active += 1;
    }
    map.set(key, entry);
  }
  return [...map.values()].sort((a, b) => {
    if (b.active !== a.active) {
      return b.active - a.active;
    }
    return compareNaturalNames(a.name, b.name);
  });
}

export interface WorkItemSummary {
  name: string;
  total: number;
  active: number;
  done: number;
}

export function summarizeWorkItems(
  tasks: readonly ScheduleTask[],
  project?: string | null,
): WorkItemSummary[] {
  const projectLower =
    project && project !== UNASSIGNED_PROJECT_FILTER ? project.trim().toLowerCase() : null;
  const map = new Map<string, WorkItemSummary>();
  for (const task of tasks) {
    if (project === UNASSIGNED_PROJECT_FILTER && normalizeProjectName(task.project)) {
      continue;
    }
    if (projectLower && (task.project ?? '').trim().toLowerCase() !== projectLower) {
      continue;
    }
    const name = normalizeWorkItemName(task.workItem);
    if (!name) {
      continue;
    }
    const key = name.toLowerCase();
    const entry = map.get(key) ?? { name, total: 0, active: 0, done: 0 };
    entry.total += 1;
    if (task.status === 'done') {
      entry.done += 1;
    } else {
      entry.active += 1;
    }
    map.set(key, entry);
  }
  return [...map.values()].sort((a, b) => {
    if (b.active !== a.active) {
      return b.active - a.active;
    }
    return compareNaturalNames(a.name, b.name);
  });
}
