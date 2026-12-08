import {
  allocateUniqueCopyName,
  formatMilestoneAsMarkdown,
  formatProjectAsMarkdown,
  formatTaskAsMarkdown,
  formatTasksAsMarkdown,
} from '@/domain/copyFormat';
import { normalizeProjectName, normalizeWorkItemName } from '@/domain/project';
import { findMilestoneSkillConfig } from '@/domain/skill';
import type { ScheduleTask } from '@/domain/task';
import { getMessages } from '@/i18n';
import { useLocaleStore } from '@/store/useLocaleStore';
import { useMilestoneSkillStore } from '@/store/useMilestoneSkillStore';
import { useProjectStore } from '@/store/useProjectStore';
import { useTaskStore } from '@/store/useTaskStore';
import { copyTextToClipboard } from './clipboard';

function tCtx() {
  return getMessages(useLocaleStore.getState().locale).contextMenu;
}

export async function copyTaskMarkdownAction(task: ScheduleTask): Promise<void> {
  const { tasks, showNotice } = useTaskStore.getState();
  const milestoneSkills = useMilestoneSkillStore.getState().items;
  const md = formatTaskAsMarkdown(task, tasks, {
    milestoneSkills,
    includeScope: true,
    includeMilestoneSkills: true,
  });
  const ok = await copyTextToClipboard(md);
  showNotice(ok ? tCtx().copiedMarkdownToast : tCtx().copyFailedToast, ok ? 'success' : 'warning');
}

export async function copyTaskIdAction(task: ScheduleTask): Promise<void> {
  const { showNotice } = useTaskStore.getState();
  const ok = await copyTextToClipboard(task.id);
  const shortId = task.id.length > 10 ? task.id.slice(0, 8) : task.id;
  showNotice(
    ok ? tCtx().copiedIdToast(shortId) : tCtx().copyFailedToast,
    ok ? 'success' : 'warning',
  );
}

export async function copyMultipleTasksMarkdownAction(taskIds: readonly string[]): Promise<void> {
  const { tasks, showNotice } = useTaskStore.getState();
  const idSet = new Set(taskIds);
  const selected = tasks.filter((t) => idSet.has(t.id));
  if (selected.length === 0) return;
  const milestoneSkills = useMilestoneSkillStore.getState().items;
  const md = formatTasksAsMarkdown(selected, tasks, milestoneSkills);
  const ok = await copyTextToClipboard(md);
  showNotice(
    ok ? tCtx().copiedSelectedToast(selected.length) : tCtx().copyFailedToast,
    ok ? 'success' : 'warning',
  );
}

export async function copyMilestoneMarkdownAction(
  project: string | undefined,
  workItem: string,
): Promise<void> {
  const { tasks, showNotice } = useTaskStore.getState();
  const milestoneSkills = useMilestoneSkillStore.getState().items;
  const normProject = normalizeProjectName(project)?.toLowerCase();
  const normWorkItem = workItem.trim().toLowerCase();
  const matching = tasks.filter((task) => {
    if (task.parentId) return false;
    if ((task.workItem ?? '').trim().toLowerCase() !== normWorkItem) return false;
    if (normProject && (task.project ?? '').trim().toLowerCase() !== normProject) return false;
    return true;
  });
  const md = formatMilestoneAsMarkdown({
    project,
    workItem,
    tasks: matching,
    allTasks: tasks,
    milestoneSkills,
  });
  const ok = await copyTextToClipboard(md);
  showNotice(
    ok ? tCtx().copiedMilestoneToast(workItem) : tCtx().copyFailedToast,
    ok ? 'success' : 'warning',
  );
}

export async function copyProjectMarkdownAction(project: string): Promise<void> {
  const { tasks, showNotice } = useTaskStore.getState();
  const milestoneSkills = useMilestoneSkillStore.getState().items;
  const directLabel = getMessages(useLocaleStore.getState().locale).workItems.directSection;
  const normProject = project.trim().toLowerCase();
  const matching = tasks.filter((t) => (t.project ?? '').trim().toLowerCase() === normProject);
  const md = formatProjectAsMarkdown({
    project,
    tasks: matching,
    allTasks: tasks,
    milestoneSkills,
    directSectionLabel: directLabel,
  });
  const ok = await copyTextToClipboard(md);
  showNotice(
    ok ? tCtx().copiedProjectToast(project) : tCtx().copyFailedToast,
    ok ? 'success' : 'warning',
  );
}

export function duplicateSingleTaskAction(task: ScheduleTask): void {
  const { duplicateTasks } = useTaskStore.getState();
  duplicateTasks([task.id], {
    titleSuffix: `(${tCtx().copySuffix})`,
    notice: tCtx().duplicatedTaskToast,
  });
}

export function duplicateMultipleTasksAction(taskIds: readonly string[]): void {
  const { duplicateTasks } = useTaskStore.getState();
  const count = taskIds.length;
  if (count === 0) return;
  duplicateTasks(taskIds, {
    titleSuffix: `(${tCtx().copySuffix})`,
    notice: tCtx().duplicatedSelectedToast(count),
  });
}

export function duplicateMilestoneAction(project: string | undefined, workItem: string): void {
  const taskStore = useTaskStore.getState();
  const projectStore = useProjectStore.getState();
  const skillStore = useMilestoneSkillStore.getState();
  const normProject = normalizeProjectName(project)?.toLowerCase();
  const normWorkItem = workItem.trim().toLowerCase();

  const existingWorkItems = new Set<string>();
  for (const wi of projectStore.savedWorkItems) {
    if (!normProject || (wi.project ?? '').trim().toLowerCase() === normProject) {
      existingWorkItems.add(wi.name);
    }
  }
  for (const task of taskStore.tasks) {
    const wi = normalizeWorkItemName(task.workItem);
    if (!wi) continue;
    if (!normProject || (task.project ?? '').trim().toLowerCase() === normProject) {
      existingWorkItems.add(wi);
    }
  }

  const nextWorkItem = allocateUniqueCopyName(workItem, [...existingWorkItems], tCtx().copySuffix);
  projectStore.createWorkItem(nextWorkItem, project);

  const matchingIds = taskStore.tasks
    .filter((task) => {
      if (task.parentId) return false;
      if ((task.workItem ?? '').trim().toLowerCase() !== normWorkItem) return false;
      if (normProject && (task.project ?? '').trim().toLowerCase() !== normProject) return false;
      return true;
    })
    .map((t) => t.id);

  if (matchingIds.length > 0) {
    taskStore.duplicateTasks(matchingIds, {
      projectOverride: project,
      workItemOverride: nextWorkItem,
      notice: tCtx().duplicatedMilestoneToast(nextWorkItem),
    });
  } else {
    taskStore.showNotice(tCtx().duplicatedMilestoneToast(nextWorkItem), 'success');
  }

  // Also clone milestone skills if configured
  const skillCfg = findMilestoneSkillConfig(skillStore.items, project, workItem);
  if (skillCfg) {
    void skillStore.saveMilestoneSkill(
      {
        project: project ?? skillCfg.project ?? null,
        workItem: nextWorkItem,
        skills: skillCfg.skills,
        rules: skillCfg.rules ?? null,
      },
      taskStore.syncMode === 'api',
    );
  }
}

export function duplicateProjectAction(project: string): void {
  const taskStore = useTaskStore.getState();
  const projectStore = useProjectStore.getState();
  const skillStore = useMilestoneSkillStore.getState();
  const normProject = project.trim().toLowerCase();

  const existingProjects = new Set<string>();
  for (const p of projectStore.savedProjects) existingProjects.add(p.name);
  for (const task of taskStore.tasks) {
    const p = normalizeProjectName(task.project);
    if (p) existingProjects.add(p);
  }

  const nextProject = allocateUniqueCopyName(project, [...existingProjects], tCtx().copySuffix);
  const existingColor = projectStore.savedProjects.find(
    (p) => p.name.trim().toLowerCase() === normProject,
  )?.colorId;
  projectStore.createProject(nextProject, existingColor);

  // Clone saved milestones under this project
  for (const wi of projectStore.savedWorkItems) {
    if ((wi.project ?? '').trim().toLowerCase() === normProject) {
      projectStore.createWorkItem(wi.name, nextProject);
    }
  }

  // Clone milestone skills under this project
  for (const cfg of skillStore.items) {
    if ((cfg.project ?? '').trim().toLowerCase() === normProject) {
      void skillStore.saveMilestoneSkill(
        {
          project: nextProject,
          workItem: cfg.workItem,
          skills: cfg.skills,
          rules: cfg.rules ?? null,
        },
        taskStore.syncMode === 'api',
      );
    }
  }

  const matchingIds = taskStore.tasks
    .filter((task) => !task.parentId && (task.project ?? '').trim().toLowerCase() === normProject)
    .map((t) => t.id);

  if (matchingIds.length > 0) {
    taskStore.duplicateTasks(matchingIds, {
      projectOverride: nextProject,
      notice: tCtx().duplicatedProjectToast(nextProject),
    });
  } else {
    taskStore.showNotice(tCtx().duplicatedProjectToast(nextProject), 'success');
  }
}
