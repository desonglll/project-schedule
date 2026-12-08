import { create } from 'zustand';
import type { MilestoneSkillConfig } from '@/domain/skill';
import type { ScheduleTask } from '@/domain/task';

export interface ShareModalPayload {
  title: string;
  subtitle?: string;
  /** Root tasks + any included child subtasks */
  tasks: ScheduleTask[];
  milestoneSkills?: MilestoneSkillConfig[];
}

interface ShareModalState {
  open: boolean;
  payload: ShareModalPayload | null;
  openShare: (payload: ShareModalPayload) => void;
  closeShare: () => void;
}

export const useShareModalStore = create<ShareModalState>((set) => ({
  open: false,
  payload: null,
  openShare: (payload) => set({ open: true, payload }),
  closeShare: () => set({ open: false, payload: null }),
}));
