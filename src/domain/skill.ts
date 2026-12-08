import { normalizeProjectName, normalizeWorkItemName } from './project.ts';

export type TaskSkillMode = 'inherit' | 'override';

export interface SkillRef {
  /** Skill identifier or path (e.g. "jai-reference", "mikeshinoda-way") */
  name: string;
  /** Optional explicit file path or URI */
  path?: string;
  /** Optional concise usage note for this scope */
  note?: string;
}

export interface MilestoneSkillConfig {
  /** Canonical lowercase scope key: `${project ?? ''}::${workItem}` */
  key: string;
  /** Optional project name (undefined means unassigned / global project) */
  project?: string;
  /** Milestone / workItem name */
  workItem: string;
  /** Bound skills for this milestone */
  skills: SkillRef[];
  /** Optional inline Markdown execution rules / constraints */
  rules?: string;
  updatedAt: string;
}

export interface UpsertMilestoneSkillInput {
  project?: string | null;
  workItem: string;
  skills?: SkillRef[];
  rules?: string | null;
}

export interface ResolvedSkillItem extends SkillRef {
  source: 'milestone' | 'parent' | 'task';
}

export interface ResolvedSkillContext {
  mode: TaskSkillMode;
  milestoneKey?: string;
  skills: ResolvedSkillItem[];
  rules?: string;
  milestoneRules?: string;
  parentRules?: string;
  taskRules?: string;
}

export function buildMilestoneSkillKey(
  project: string | null | undefined,
  workItem: string | null | undefined,
): string | null {
  const normalizedWorkItem = normalizeWorkItemName(workItem);
  if (!normalizedWorkItem) {
    return null;
  }
  const normalizedProject = normalizeProjectName(project);
  return `${(normalizedProject ?? '').toLowerCase()}::${normalizedWorkItem.toLowerCase()}`;
}

export function normalizeSkillRef(raw: unknown): SkillRef | null {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    // Support compact CLI syntax: "name::path::note" or "name::path"
    const parts = trimmed.split('::').map((part) => part.trim());
    const name = parts[0] ?? '';
    if (!name) return null;
    const skillPath = parts[1] || undefined;
    const note = parts.slice(2).join('::').trim() || undefined;
    return {
      name: name.slice(0, 120),
      ...(skillPath ? { path: skillPath.slice(0, 400) } : {}),
      ...(note ? { note: note.slice(0, 400) } : {}),
    };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const name = typeof obj.name === 'string' ? obj.name.trim() : '';
  if (!name) {
    return null;
  }
  const skillPath =
    typeof obj.path === 'string' && obj.path.trim() ? obj.path.trim().slice(0, 400) : undefined;
  const note =
    typeof obj.note === 'string' && obj.note.trim() ? obj.note.trim().slice(0, 400) : undefined;
  return {
    name: name.slice(0, 120),
    ...(skillPath ? { path: skillPath } : {}),
    ...(note ? { note } : {}),
  };
}

export function normalizeSkillRefList(raw: unknown): SkillRef[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const seen = new Map<string, SkillRef>();
  for (const item of raw) {
    const normalized = normalizeSkillRef(item);
    if (!normalized) continue;
    const key = normalized.name.toLowerCase();
    const prev = seen.get(key);
    seen.set(key, {
      name: normalized.name,
      ...((normalized.path ?? prev?.path) ? { path: normalized.path ?? prev?.path } : {}),
      ...((normalized.note ?? prev?.note) ? { note: normalized.note ?? prev?.note } : {}),
    });
  }
  return [...seen.values()];
}

export function normalizeSkillRules(raw: string | null | undefined): string | undefined {
  if (typeof raw !== 'string') {
    return undefined;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function normalizeSkillMode(raw: unknown): TaskSkillMode | undefined {
  if (raw === 'inherit' || raw === 'override') {
    return raw;
  }
  return undefined;
}

export function normalizeMilestoneSkillConfig(raw: unknown): MilestoneSkillConfig | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const workItem = normalizeWorkItemName(
    typeof obj.workItem === 'string'
      ? obj.workItem
      : typeof obj.milestone === 'string'
        ? obj.milestone
        : undefined,
  );
  if (!workItem) {
    return null;
  }
  const project = normalizeProjectName(typeof obj.project === 'string' ? obj.project : undefined);
  const key = buildMilestoneSkillKey(project, workItem);
  if (!key) {
    return null;
  }
  const skills = normalizeSkillRefList(obj.skills);
  const rules = normalizeSkillRules(typeof obj.rules === 'string' ? obj.rules : undefined);
  if (skills.length === 0 && !rules) {
    return null;
  }
  const updatedAt =
    typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
      ? obj.updatedAt.trim()
      : new Date().toISOString();
  return {
    key,
    ...(project ? { project } : {}),
    workItem,
    skills,
    ...(rules ? { rules } : {}),
    updatedAt,
  };
}

export function findMilestoneSkillConfig(
  configs: readonly MilestoneSkillConfig[],
  project: string | null | undefined,
  workItem: string | null | undefined,
): MilestoneSkillConfig | undefined {
  const exactKey = buildMilestoneSkillKey(project, workItem);
  if (!exactKey) {
    return undefined;
  }
  const exact = configs.find((item) => item.key === exactKey);
  if (exact) {
    return exact;
  }
  // Fallback: if project is set, allow a global (unscoped) milestone skill config with the same workItem name
  if (normalizeProjectName(project)) {
    const globalKey = buildMilestoneSkillKey(undefined, workItem);
    if (globalKey) {
      return configs.find((item) => item.key === globalKey);
    }
  }
  return undefined;
}

export function resolveEffectiveSkills(input: {
  task: {
    project?: string;
    workItem?: string;
    skills?: SkillRef[];
    skillRules?: string;
    skillMode?: TaskSkillMode;
  };
  parentTask?: {
    project?: string;
    workItem?: string;
    skills?: SkillRef[];
    skillRules?: string;
    skillMode?: TaskSkillMode;
  } | null;
  milestoneSkills: readonly MilestoneSkillConfig[];
}): ResolvedSkillContext {
  const { task, parentTask, milestoneSkills } = input;
  const mode: TaskSkillMode = task.skillMode === 'override' ? 'override' : 'inherit';
  const effectiveProject = task.project ?? parentTask?.project;
  const effectiveWorkItem = task.workItem ?? parentTask?.workItem;
  const milestoneConfig = findMilestoneSkillConfig(
    milestoneSkills,
    effectiveProject,
    effectiveWorkItem,
  );

  const mergedMap = new Map<string, ResolvedSkillItem>();
  const addList = (list: readonly SkillRef[] | undefined, source: ResolvedSkillItem['source']) => {
    if (!list) return;
    for (const ref of list) {
      const normalized = normalizeSkillRef(ref);
      if (!normalized) continue;
      const key = normalized.name.toLowerCase();
      const prev = mergedMap.get(key);
      mergedMap.set(key, {
        name: normalized.name,
        ...((normalized.path ?? prev?.path) ? { path: normalized.path ?? prev?.path } : {}),
        ...((normalized.note ?? prev?.note) ? { note: normalized.note ?? prev?.note } : {}),
        source,
      });
    }
  };

  let milestoneRules: string | undefined;
  let parentRules: string | undefined;
  const taskRules = normalizeSkillRules(task.skillRules);

  if (mode === 'inherit') {
    if (milestoneConfig && parentTask?.skillMode !== 'override') {
      addList(milestoneConfig.skills, 'milestone');
      milestoneRules = normalizeSkillRules(milestoneConfig.rules);
    }
    if (parentTask) {
      addList(parentTask.skills, 'parent');
      parentRules = normalizeSkillRules(parentTask.skillRules);
    }
  }
  addList(task.skills, 'task');

  const ruleSections: string[] = [];
  if (milestoneRules) ruleSections.push(milestoneRules);
  if (parentRules) ruleSections.push(parentRules);
  if (taskRules) ruleSections.push(taskRules);

  return {
    mode,
    ...(milestoneConfig ? { milestoneKey: milestoneConfig.key } : {}),
    skills: [...mergedMap.values()],
    ...(ruleSections.length > 0 ? { rules: ruleSections.join('\n\n') } : {}),
    ...(milestoneRules ? { milestoneRules } : {}),
    ...(parentRules ? { parentRules } : {}),
    ...(taskRules ? { taskRules } : {}),
  };
}
