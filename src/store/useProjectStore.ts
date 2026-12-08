import { create } from 'zustand';
import { normalizeProjectName, normalizeWorkItemName } from '@/domain/project';
import {
  loadInitialUiViewState,
  type PersistedViewMode,
  saveStoredUiViewState,
} from '@/storage/uiViewState';

const PROJECTS_STORAGE_KEY = 'project-schedule:projects:v1';
const WORK_ITEMS_STORAGE_KEY = 'project-schedule:work-items:v1';

export type TaskViewMode = PersistedViewMode;

export interface SavedProjectMeta {
  name: string;
  colorId?: string;
}

export interface SavedWorkItemMeta {
  name: string;
  project?: string;
}

function loadSavedProjects(): SavedProjectMeta[] {
  if (typeof window === 'undefined') {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(PROJECTS_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(
      (item): item is SavedProjectMeta =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as SavedProjectMeta).name === 'string' &&
        Boolean((item as SavedProjectMeta).name.trim()),
    );
  } catch {
    return [];
  }
}

function saveSavedProjects(list: SavedProjectMeta[]): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(PROJECTS_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors
  }
}

function loadSavedWorkItems(): SavedWorkItemMeta[] {
  if (typeof window === 'undefined') {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(WORK_ITEMS_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(
      (item): item is SavedWorkItemMeta =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as SavedWorkItemMeta).name === 'string' &&
        Boolean((item as SavedWorkItemMeta).name.trim()),
    );
  } catch {
    return [];
  }
}

function saveSavedWorkItems(list: SavedWorkItemMeta[]): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(WORK_ITEMS_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors
  }
}

function sameOptionalKey(a: string | undefined, b: string | undefined): boolean {
  return (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();
}

const initialUiView = loadInitialUiViewState();

interface ProjectStoreState {
  savedProjects: SavedProjectMeta[];
  savedWorkItems: SavedWorkItemMeta[];
  selectedProject: string | null;
  viewMode: TaskViewMode;
  setSelectedProject: (project: string | null) => void;
  setViewMode: (mode: TaskViewMode) => void;
  createProject: (rawName: string, colorId?: string) => string | null;
  setProjectColor: (name: string, colorId: string) => void;
  renameSavedProject: (oldName: string, newName: string) => string | null;
  removeSavedProject: (name: string) => void;
  createWorkItem: (rawName: string, project?: string) => string | null;
  renameSavedWorkItem: (
    project: string | undefined,
    oldName: string,
    newName: string,
  ) => string | null;
  removeSavedWorkItem: (project: string | undefined, name: string) => void;
}

export const useProjectStore = create<ProjectStoreState>((set, get) => ({
  savedProjects: loadSavedProjects(),
  savedWorkItems: loadSavedWorkItems(),
  selectedProject: initialUiView.selectedProject,
  viewMode: initialUiView.viewMode,

  setSelectedProject: (selectedProject) => {
    saveStoredUiViewState({ selectedProject });
    set({ selectedProject });
  },

  setViewMode: (viewMode) => {
    saveStoredUiViewState({ viewMode });
    set({ viewMode });
  },

  createProject: (rawName, colorId) => {
    const name = normalizeProjectName(rawName);
    if (!name) {
      return null;
    }
    const existing = get().savedProjects;
    const match = existing.find((p) => p.name.toLowerCase() === name.toLowerCase());
    if (match) {
      if (colorId && match.colorId !== colorId) {
        const next = existing.map((p) => (p.name === match.name ? { ...p, colorId } : p));
        saveSavedProjects(next);
        set({ savedProjects: next });
      }
      return match.name;
    }
    const next = [...existing, { name, ...(colorId ? { colorId } : {}) }];
    saveSavedProjects(next);
    set({ savedProjects: next });
    return name;
  },

  setProjectColor: (name, colorId) => {
    const existing = get().savedProjects;
    const exists = existing.some((p) => p.name.toLowerCase() === name.toLowerCase());
    const next = exists
      ? existing.map((p) => (p.name.toLowerCase() === name.toLowerCase() ? { ...p, colorId } : p))
      : [...existing, { name, colorId }];
    saveSavedProjects(next);
    set({ savedProjects: next });
  },

  renameSavedProject: (oldName, rawNewName) => {
    const nextName = normalizeProjectName(rawNewName);
    if (!nextName) {
      return null;
    }
    const existing = get().savedProjects;
    const oldMeta = existing.find((p) => p.name.toLowerCase() === oldName.toLowerCase());
    const filtered = existing.filter(
      (p) =>
        p.name.toLowerCase() !== oldName.toLowerCase() &&
        p.name.toLowerCase() !== nextName.toLowerCase(),
    );
    const next = [
      ...filtered,
      { name: nextName, ...(oldMeta?.colorId ? { colorId: oldMeta.colorId } : {}) },
    ];
    saveSavedProjects(next);

    const nextWorkItems = get().savedWorkItems.map((item) =>
      sameOptionalKey(item.project, oldName) ? { ...item, project: nextName } : item,
    );
    saveSavedWorkItems(nextWorkItems);

    set((state) => {
      const nextSelected =
        state.selectedProject?.toLowerCase() === oldName.toLowerCase()
          ? nextName
          : state.selectedProject;
      if (nextSelected !== state.selectedProject) {
        saveStoredUiViewState({ selectedProject: nextSelected });
      }
      return {
        savedProjects: next,
        savedWorkItems: nextWorkItems,
        selectedProject: nextSelected,
      };
    });
    return nextName;
  },

  removeSavedProject: (name) => {
    const next = get().savedProjects.filter((p) => p.name.toLowerCase() !== name.toLowerCase());
    saveSavedProjects(next);

    const nextWorkItems = get().savedWorkItems.map((item) =>
      sameOptionalKey(item.project, name) ? { name: item.name } : item,
    );
    saveSavedWorkItems(nextWorkItems);

    set((state) => {
      const nextSelected =
        state.selectedProject?.toLowerCase() === name.toLowerCase() ? null : state.selectedProject;
      if (nextSelected !== state.selectedProject) {
        saveStoredUiViewState({ selectedProject: nextSelected });
      }
      return {
        savedProjects: next,
        savedWorkItems: nextWorkItems,
        selectedProject: nextSelected,
      };
    });
  },

  createWorkItem: (rawName, rawProject) => {
    const name = normalizeWorkItemName(rawName);
    if (!name) {
      return null;
    }
    const project = normalizeProjectName(rawProject);
    const existing = get().savedWorkItems;
    const match = existing.find(
      (item) =>
        item.name.toLowerCase() === name.toLowerCase() && sameOptionalKey(item.project, project),
    );
    if (match) {
      return match.name;
    }
    const next = [...existing, { name, ...(project ? { project } : {}) }];
    saveSavedWorkItems(next);
    set({ savedWorkItems: next });
    return name;
  },

  renameSavedWorkItem: (rawProject, oldName, rawNewName) => {
    const nextName = normalizeWorkItemName(rawNewName);
    if (!nextName) {
      return null;
    }
    const project = normalizeProjectName(rawProject);
    const oldLower = oldName.trim().toLowerCase();
    const existing = get().savedWorkItems;
    const filtered = existing.filter((item) => {
      const sameProj = project ? sameOptionalKey(item.project, project) : true;
      if (!sameProj) return true;
      const lower = item.name.toLowerCase();
      return lower !== oldLower && lower !== nextName.toLowerCase();
    });
    const next = [...filtered, { name: nextName, ...(project ? { project } : {}) }];
    saveSavedWorkItems(next);
    set({ savedWorkItems: next });
    return nextName;
  },

  removeSavedWorkItem: (rawProject, name) => {
    const project = normalizeProjectName(rawProject);
    const targetLower = name.trim().toLowerCase();
    const next = get().savedWorkItems.filter((item) => {
      const sameProj = project ? sameOptionalKey(item.project, project) : true;
      if (!sameProj) return true;
      return item.name.toLowerCase() !== targetLower;
    });
    saveSavedWorkItems(next);
    set({ savedWorkItems: next });
  },
}));
