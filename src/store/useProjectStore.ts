import { create } from 'zustand';
import { normalizeProjectName } from '@/domain/project';

const PROJECTS_STORAGE_KEY = 'project-schedule:projects:v1';

export interface SavedProjectMeta {
  name: string;
  colorId?: string;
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

interface ProjectStoreState {
  savedProjects: SavedProjectMeta[];
  selectedProject: string | null;
  setSelectedProject: (project: string | null) => void;
  createProject: (rawName: string, colorId?: string) => string | null;
  setProjectColor: (name: string, colorId: string) => void;
  renameSavedProject: (oldName: string, newName: string) => string | null;
  removeSavedProject: (name: string) => void;
}

export const useProjectStore = create<ProjectStoreState>((set, get) => ({
  savedProjects: loadSavedProjects(),
  selectedProject: null,

  setSelectedProject: (selectedProject) => set({ selectedProject }),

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
    set((state) => ({
      savedProjects: next,
      selectedProject:
        state.selectedProject?.toLowerCase() === oldName.toLowerCase()
          ? nextName
          : state.selectedProject,
    }));
    return nextName;
  },

  removeSavedProject: (name) => {
    const next = get().savedProjects.filter((p) => p.name.toLowerCase() !== name.toLowerCase());
    saveSavedProjects(next);
    set((state) => ({
      savedProjects: next,
      selectedProject:
        state.selectedProject?.toLowerCase() === name.toLowerCase() ? null : state.selectedProject,
    }));
  },
}));
