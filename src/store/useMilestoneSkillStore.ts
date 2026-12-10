import { create } from 'zustand';
import {
  deleteRemoteMilestoneSkill,
  fetchRemoteMilestoneSkills,
  upsertRemoteMilestoneSkill,
} from '@/api/scheduleApi';
import {
  normalizeProjectName,
  normalizeWorkItemName,
  UNASSIGNED_PROJECT_FILTER,
} from '@/domain/project';
import {
  buildMilestoneSkillKey,
  findMilestoneSkillConfig,
  type MilestoneSkillConfig,
  normalizeMilestoneSkillConfig,
  normalizeSkillRefList,
  normalizeSkillRules,
  type UpsertMilestoneSkillInput,
} from '@/domain/skill';

export const MILESTONE_SKILLS_STORAGE_KEY = 'project-schedule:milestone-skills:v1';

const dirtyUpsertKeys = new Set<string>();
const dirtyDeletedScopes = new Map<string, { project?: string; workItem: string }>();
const keyRequestSeq = new Map<string, number>();

function nextKeySeq(key: string): number {
  const next = (keyRequestSeq.get(key) ?? 0) + 1;
  keyRequestSeq.set(key, next);
  return next;
}

function loadStoredMilestoneSkills(): MilestoneSkillConfig[] {
  if (typeof window === 'undefined') {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(MILESTONE_SKILLS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((entry) => normalizeMilestoneSkillConfig(entry))
      .filter((entry): entry is MilestoneSkillConfig => entry !== null);
  } catch {
    return [];
  }
}

function saveStoredMilestoneSkills(items: readonly MilestoneSkillConfig[]): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(MILESTONE_SKILLS_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

interface MilestoneSkillStoreState {
  items: MilestoneSkillConfig[];
  hydrateFromApi: () => Promise<void>;
  reloadFromLocalStorage: () => void;
  reset: () => void;
  getForScope: (
    project: string | null | undefined,
    workItem: string | null | undefined,
  ) => MilestoneSkillConfig | undefined;
  saveMilestoneSkill: (
    input: UpsertMilestoneSkillInput,
    syncToApi: boolean,
  ) => Promise<MilestoneSkillConfig | null>;
  deleteMilestoneSkill: (
    project: string | null | undefined,
    workItem: string,
    syncToApi: boolean,
  ) => Promise<void>;
  renameMilestoneScope: (
    project: string | null | undefined,
    oldWorkItem: string,
    newWorkItem: string,
    syncToApi: boolean,
  ) => Promise<void>;
  renameProjectScope: (oldProject: string, newProject: string, syncToApi: boolean) => Promise<void>;
  clearProjectScope: (project: string, syncToApi: boolean) => Promise<void>;
}

export const useMilestoneSkillStore = create<MilestoneSkillStoreState>((set, get) => ({
  items: loadStoredMilestoneSkills(),

  hydrateFromApi: async () => {
    // Flush any pending offline edits/deletions before adopting remote state
    if (dirtyUpsertKeys.size > 0 || dirtyDeletedScopes.size > 0) {
      const localMap = new Map(get().items.map((item) => [item.key, item]));
      for (const key of [...dirtyUpsertKeys]) {
        const localItem = localMap.get(key);
        if (!localItem) {
          dirtyUpsertKeys.delete(key);
          continue;
        }
        try {
          await upsertRemoteMilestoneSkill({
            project: localItem.project ?? null,
            workItem: localItem.workItem,
            skills: localItem.skills,
            rules: localItem.rules ?? null,
          });
          dirtyUpsertKeys.delete(key);
        } catch {
          // Remain dirty for next hydrate
        }
      }
      for (const [key, scope] of [...dirtyDeletedScopes.entries()]) {
        try {
          const ok = await deleteRemoteMilestoneSkill(scope.project, scope.workItem);
          if (ok) {
            dirtyDeletedScopes.delete(key);
          }
        } catch {
          // Remain pending
        }
      }
    }

    const remote = await fetchRemoteMilestoneSkills();
    if (!remote) return;
    const normalizedRemote = remote
      .map((entry) => normalizeMilestoneSkillConfig(entry))
      .filter((entry): entry is MilestoneSkillConfig => entry !== null);

    // Preserve any still-dirty local edits/tombstones instead of blindly wiping them
    const localMap = new Map(get().items.map((item) => [item.key, item]));
    const mergedMap = new Map<string, MilestoneSkillConfig>();
    for (const item of normalizedRemote) {
      if (dirtyDeletedScopes.has(item.key)) continue;
      mergedMap.set(item.key, item);
    }
    for (const key of dirtyUpsertKeys) {
      const localItem = localMap.get(key);
      if (localItem) {
        mergedMap.set(key, localItem);
      }
    }
    const merged = [...mergedMap.values()];
    saveStoredMilestoneSkills(merged);
    set({ items: merged });
  },

  reloadFromLocalStorage: () => {
    set({ items: loadStoredMilestoneSkills() });
  },

  reset: () => {
    dirtyUpsertKeys.clear();
    dirtyDeletedScopes.clear();
    keyRequestSeq.clear();
    saveStoredMilestoneSkills([]);
    set({ items: [] });
  },

  getForScope: (project, workItem) => findMilestoneSkillConfig(get().items, project, workItem),

  saveMilestoneSkill: async (input, syncToApi) => {
    const workItem = normalizeWorkItemName(input.workItem);
    if (!workItem) return null;
    const project = normalizeProjectName(input.project);
    const key = buildMilestoneSkillKey(project, workItem);
    if (!key) return null;

    const seq = nextKeySeq(key);
    const skills = normalizeSkillRefList(input.skills ?? []);
    const rules = normalizeSkillRules(input.rules);
    const prev = get().items;
    const remaining = prev.filter((item) => item.key !== key);

    let nextItem: MilestoneSkillConfig | null = null;
    if (skills.length > 0 || rules) {
      nextItem = {
        key,
        ...(project ? { project } : {}),
        workItem,
        skills,
        ...(rules ? { rules } : {}),
        updatedAt: new Date().toISOString(),
      };
      dirtyUpsertKeys.add(key);
      dirtyDeletedScopes.delete(key);
    } else {
      dirtyUpsertKeys.delete(key);
      dirtyDeletedScopes.set(key, { project, workItem });
    }

    const nextList = nextItem ? [...remaining, nextItem] : remaining;
    saveStoredMilestoneSkills(nextList);
    set({ items: nextList });

    if (syncToApi) {
      try {
        const res = await upsertRemoteMilestoneSkill({
          project: project ?? null,
          workItem,
          skills,
          rules: rules ?? null,
        });
        if (keyRequestSeq.get(key) !== seq) {
          return nextItem;
        }
        dirtyUpsertKeys.delete(key);
        dirtyDeletedScopes.delete(key);
        if (res.item) {
          const synced = [...get().items.filter((i) => i.key !== key), res.item];
          saveStoredMilestoneSkills(synced);
          set({ items: synced });
          return res.item;
        }
      } catch {
        // Keep dirty marker so next hydrate reconciles instead of wiping
      }
    }
    return nextItem;
  },

  deleteMilestoneSkill: async (project, workItem, syncToApi) => {
    const normalizedProject =
      project === UNASSIGNED_PROJECT_FILTER ? undefined : normalizeProjectName(project);
    const normalizedWorkItem = normalizeWorkItemName(workItem);
    if (!normalizedWorkItem) return;
    const key = buildMilestoneSkillKey(normalizedProject, normalizedWorkItem);
    if (!key) return;

    const seq = nextKeySeq(key);
    dirtyUpsertKeys.delete(key);
    dirtyDeletedScopes.set(key, { project: normalizedProject, workItem: normalizedWorkItem });

    const nextList = get().items.filter((item) => item.key !== key);
    saveStoredMilestoneSkills(nextList);
    set({ items: nextList });

    if (syncToApi) {
      try {
        const ok = await deleteRemoteMilestoneSkill(normalizedProject, normalizedWorkItem);
        if (ok && keyRequestSeq.get(key) === seq) {
          dirtyDeletedScopes.delete(key);
        }
      } catch {
        // Keep tombstone pending for next hydrate
      }
    }
  },

  renameMilestoneScope: async (project, oldWorkItem, newWorkItem, syncToApi) => {
    const normalizedNew = normalizeWorkItemName(newWorkItem);
    const oldLower = oldWorkItem.trim().toLowerCase();
    if (!oldLower || !normalizedNew) return;

    const isUnassignedOnly = project === UNASSIGNED_PROJECT_FILTER;
    const normalizedProject = isUnassignedOnly ? undefined : normalizeProjectName(project);
    const matching = get().items.filter((item) => {
      if (item.workItem.trim().toLowerCase() !== oldLower) return false;
      if (isUnassignedOnly) return !normalizeProjectName(item.project);
      if (normalizedProject) {
        return (item.project ?? '').trim().toLowerCase() === normalizedProject.toLowerCase();
      }
      return true;
    });

    for (const existing of matching) {
      const targetProject = existing.project ?? normalizedProject ?? null;
      const newKey = buildMilestoneSkillKey(targetProject, normalizedNew);
      await get().saveMilestoneSkill(
        {
          project: targetProject,
          workItem: normalizedNew,
          skills: existing.skills,
          rules: existing.rules ?? null,
        },
        syncToApi,
      );
      if (newKey && existing.key !== newKey) {
        await get().deleteMilestoneSkill(targetProject, existing.workItem, syncToApi);
      }
    }
  },

  renameProjectScope: async (oldProject, newProject, syncToApi) => {
    const oldLower = oldProject.trim().toLowerCase();
    const normalizedNew = normalizeProjectName(newProject);
    if (!oldLower || !normalizedNew) return;
    const matching = get().items.filter(
      (item) => (item.project ?? '').trim().toLowerCase() === oldLower,
    );
    for (const existing of matching) {
      const newKey = buildMilestoneSkillKey(normalizedNew, existing.workItem);
      await get().saveMilestoneSkill(
        {
          project: normalizedNew,
          workItem: existing.workItem,
          skills: existing.skills,
          rules: existing.rules ?? null,
        },
        syncToApi,
      );
      if (newKey && existing.key !== newKey) {
        await get().deleteMilestoneSkill(existing.project, existing.workItem, syncToApi);
      }
    }
  },

  clearProjectScope: async (project, syncToApi) => {
    const targetLower = project.trim().toLowerCase();
    if (!targetLower) return;
    const matching = get().items.filter(
      (item) => (item.project ?? '').trim().toLowerCase() === targetLower,
    );
    for (const existing of matching) {
      const newKey = buildMilestoneSkillKey(null, existing.workItem);
      await get().saveMilestoneSkill(
        {
          project: null,
          workItem: existing.workItem,
          skills: existing.skills,
          rules: existing.rules ?? null,
        },
        syncToApi,
      );
      if (newKey && existing.key !== newKey) {
        await get().deleteMilestoneSkill(existing.project, existing.workItem, syncToApi);
      }
    }
  },
}));
