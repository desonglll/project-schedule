import { allocateUniqueCopyName } from '@/domain/copyFormat';
import { normalizeProjectName, normalizeWorkItemName } from '@/domain/project';
import {
  collectShareTaskBundle,
  formatShareCleanMarkdown,
  formatSharePlainText,
  formatSharePlainTitles,
  formatShareTitlesOnly,
} from '@/domain/shareFormat';
import { findMilestoneSkillConfig } from '@/domain/skill';
import type { ScheduleTask } from '@/domain/task';
import { getMessages } from '@/i18n';
import { useLocaleStore } from '@/store/useLocaleStore';
import { useMilestoneSkillStore } from '@/store/useMilestoneSkillStore';
import { useProjectStore } from '@/store/useProjectStore';
import { useShareModalStore } from '@/store/useShareModalStore';
import { useTaskStore } from '@/store/useTaskStore';
import { copyTextToClipboard } from './clipboard';

function tCtx() {
  return getMessages(useLocaleStore.getState().locale).contextMenu;
}

export type TitleCopyMode = 'plain-l1' | 'plain-l12' | 'md-l1' | 'md-l12';

function formatByTitleCopyMode(bundle: ScheduleTask[], mode: TitleCopyMode): string {
  switch (mode) {
    case 'plain-l1':
      return formatSharePlainTitles({ tasks: bundle }, { includeSubtasks: false });
    case 'plain-l12':
      return formatSharePlainTitles({ tasks: bundle }, { includeSubtasks: true });
    case 'md-l1':
      return formatShareTitlesOnly({ tasks: bundle }, { includeSubtasks: false });
    case 'md-l12':
      return formatShareTitlesOnly({ tasks: bundle }, { includeSubtasks: true });
  }
}

export async function copyTaskTitleAction(
  task: ScheduleTask,
  mode: TitleCopyMode = 'md-l12',
): Promise<void> {
  const { tasks, showNotice } = useTaskStore.getState();
  const { bundle } = collectShareTaskBundle([task], tasks);
  const text = formatByTitleCopyMode(bundle, mode);
  const ok = await copyTextToClipboard(text);
  showNotice(ok ? tCtx().copiedTitleToast : tCtx().copyFailedToast, ok ? 'success' : 'warning');
}

export async function copyMultipleTaskTitlesAction(
  taskIds: readonly string[],
  mode: TitleCopyMode = 'md-l12',
): Promise<void> {
  const { tasks, showNotice } = useTaskStore.getState();
  const idSet = new Set(taskIds);
  const selected = tasks.filter((t) => idSet.has(t.id));
  if (selected.length === 0) return;
  const { roots, bundle } = collectShareTaskBundle(selected, tasks);
  const text = formatByTitleCopyMode(bundle, mode);
  const ok = await copyTextToClipboard(text);
  showNotice(
    ok ? tCtx().copiedTitlesToast(roots.length) : tCtx().copyFailedToast,
    ok ? 'success' : 'warning',
  );
}

export async function copyMilestoneTitlesAction(
  project: string | undefined,
  workItem: string,
  mode: TitleCopyMode = 'md-l12',
): Promise<void> {
  const { tasks, showNotice } = useTaskStore.getState();
  const normProject = normalizeProjectName(project)?.toLowerCase();
  const normWorkItem = workItem.trim().toLowerCase();
  const matching = tasks.filter((task) => {
    if (task.parentId) return false;
    if ((task.workItem ?? '').trim().toLowerCase() !== normWorkItem) return false;
    if (normProject && (task.project ?? '').trim().toLowerCase() !== normProject) return false;
    return true;
  });
  if (matching.length === 0) return;
  const { bundle } = collectShareTaskBundle(matching, tasks);
  const text = formatByTitleCopyMode(bundle, mode);
  const ok = await copyTextToClipboard(text);
  showNotice(
    ok ? tCtx().copiedTitlesToast(matching.length) : tCtx().copyFailedToast,
    ok ? 'success' : 'warning',
  );
}

export async function copyProjectTitlesAction(
  project: string,
  mode: TitleCopyMode = 'md-l12',
): Promise<void> {
  const { tasks, showNotice } = useTaskStore.getState();
  const normProject = project.trim().toLowerCase();
  const matching = tasks.filter(
    (t) => !t.parentId && (t.project ?? '').trim().toLowerCase() === normProject,
  );
  if (matching.length === 0) return;
  const { bundle } = collectShareTaskBundle(matching, tasks);
  const text = formatByTitleCopyMode(bundle, mode);
  const ok = await copyTextToClipboard(text);
  showNotice(
    ok ? tCtx().copiedTitlesToast(matching.length) : tCtx().copyFailedToast,
    ok ? 'success' : 'warning',
  );
}

export async function copyTaskPlainTextAction(task: ScheduleTask): Promise<void> {
  const { tasks, showNotice } = useTaskStore.getState();
  const locale = useLocaleStore.getState().locale;
  const milestoneSkills = useMilestoneSkillStore.getState().items;
  const { bundle } = collectShareTaskBundle([task], tasks);
  const text = formatSharePlainText(
    { title: task.title, tasks: bundle, milestoneSkills },
    { includeSubtasks: true, includeDetails: true, locale },
  );
  const ok = await copyTextToClipboard(text);
  showNotice(ok ? tCtx().copiedMarkdownToast : tCtx().copyFailedToast, ok ? 'success' : 'warning');
}

export async function copyMultipleTasksPlainTextAction(taskIds: readonly string[]): Promise<void> {
  const { tasks, showNotice } = useTaskStore.getState();
  const locale = useLocaleStore.getState().locale;
  const idSet = new Set(taskIds);
  const selected = tasks.filter((t) => idSet.has(t.id));
  if (selected.length === 0) return;
  const milestoneSkills = useMilestoneSkillStore.getState().items;
  const { roots, bundle } = collectShareTaskBundle(selected, tasks);
  const title =
    roots.length === 1 && roots[0]
      ? roots[0].title
      : locale === 'en'
        ? `Selected ${roots.length} tasks`
        : locale === 'ja'
          ? `選択中の ${roots.length} 件のタスク`
          : `已选 ${roots.length} 项任务`;
  const text = formatSharePlainText(
    { title, tasks: bundle, milestoneSkills },
    { includeSubtasks: true, includeDetails: true, locale },
  );
  const ok = await copyTextToClipboard(text);
  showNotice(
    ok ? tCtx().copiedSelectedToast(roots.length) : tCtx().copyFailedToast,
    ok ? 'success' : 'warning',
  );
}

export async function copyMilestonePlainTextAction(
  project: string | undefined,
  workItem: string,
): Promise<void> {
  const { tasks, showNotice } = useTaskStore.getState();
  const locale = useLocaleStore.getState().locale;
  const milestoneSkills = useMilestoneSkillStore.getState().items;
  const normProject = normalizeProjectName(project)?.toLowerCase();
  const normWorkItem = workItem.trim().toLowerCase();
  const matching = tasks.filter((task) => {
    if (task.parentId) return false;
    if ((task.workItem ?? '').trim().toLowerCase() !== normWorkItem) return false;
    if (normProject && (task.project ?? '').trim().toLowerCase() !== normProject) return false;
    return true;
  });
  const { bundle } = collectShareTaskBundle(matching, tasks);
  const title = project ? `${project} · ${workItem}` : workItem;
  const text = formatSharePlainText(
    { title, tasks: bundle, milestoneSkills },
    { includeSubtasks: true, includeDetails: true, locale },
  );
  const ok = await copyTextToClipboard(text);
  showNotice(
    ok ? tCtx().copiedMilestoneToast(workItem) : tCtx().copyFailedToast,
    ok ? 'success' : 'warning',
  );
}

export async function copyProjectPlainTextAction(project: string): Promise<void> {
  const { tasks, showNotice } = useTaskStore.getState();
  const locale = useLocaleStore.getState().locale;
  const milestoneSkills = useMilestoneSkillStore.getState().items;
  const normProject = project.trim().toLowerCase();
  const matching = tasks.filter(
    (t) => !t.parentId && (t.project ?? '').trim().toLowerCase() === normProject,
  );
  const { bundle } = collectShareTaskBundle(matching, tasks);
  const text = formatSharePlainText(
    { title: project, tasks: bundle, milestoneSkills },
    { includeSubtasks: true, includeDetails: true, locale },
  );
  const ok = await copyTextToClipboard(text);
  showNotice(
    ok ? tCtx().copiedProjectToast(project) : tCtx().copyFailedToast,
    ok ? 'success' : 'warning',
  );
}

export function openShareModalForTask(task: ScheduleTask): void {
  const { tasks } = useTaskStore.getState();
  const milestoneSkills = useMilestoneSkillStore.getState().items;
  const { bundle } = collectShareTaskBundle([task], tasks);
  const scope = [task.project, task.workItem].filter(Boolean).join(' · ');
  useShareModalStore.getState().openShare({
    title: task.title,
    subtitle: scope || undefined,
    tasks: bundle,
    milestoneSkills,
  });
}

export function openShareModalForTasks(taskIds: readonly string[]): void {
  const { tasks } = useTaskStore.getState();
  const locale = useLocaleStore.getState().locale;
  const idSet = new Set(taskIds);
  const selected = tasks.filter((t) => idSet.has(t.id));
  if (selected.length === 0) return;
  const milestoneSkills = useMilestoneSkillStore.getState().items;
  const { roots, bundle } = collectShareTaskBundle(selected, tasks);
  const title =
    roots.length === 1 && roots[0]
      ? roots[0].title
      : locale === 'en'
        ? `Selected ${roots.length} tasks`
        : locale === 'ja'
          ? `選択中の ${roots.length} 件のタスク`
          : `任务进展（${roots.length} 项）`;
  useShareModalStore.getState().openShare({
    title,
    tasks: bundle,
    milestoneSkills,
  });
}

export function openShareModalForMilestone(project: string | undefined, workItem: string): void {
  const { tasks } = useTaskStore.getState();
  const milestoneSkills = useMilestoneSkillStore.getState().items;
  const normProject = normalizeProjectName(project)?.toLowerCase();
  const normWorkItem = workItem.trim().toLowerCase();
  const matching = tasks.filter((task) => {
    if (task.parentId) return false;
    if ((task.workItem ?? '').trim().toLowerCase() !== normWorkItem) return false;
    if (normProject && (task.project ?? '').trim().toLowerCase() !== normProject) return false;
    return true;
  });
  const { bundle } = collectShareTaskBundle(matching, tasks);
  useShareModalStore.getState().openShare({
    title: project ? `${project} · ${workItem}` : workItem,
    tasks: bundle,
    milestoneSkills,
  });
}

export function openShareModalForProject(project: string): void {
  const { tasks } = useTaskStore.getState();
  const milestoneSkills = useMilestoneSkillStore.getState().items;
  const normProject = project.trim().toLowerCase();
  const matching = tasks.filter(
    (t) => !t.parentId && (t.project ?? '').trim().toLowerCase() === normProject,
  );
  const { bundle } = collectShareTaskBundle(matching, tasks);
  useShareModalStore.getState().openShare({
    title: project,
    tasks: bundle,
    milestoneSkills,
  });
}

export async function copyTaskMarkdownAction(task: ScheduleTask): Promise<void> {
  const { tasks, showNotice } = useTaskStore.getState();
  const locale = useLocaleStore.getState().locale;
  const milestoneSkills = useMilestoneSkillStore.getState().items;
  const { bundle } = collectShareTaskBundle([task], tasks);
  const md = formatShareCleanMarkdown(
    { title: task.title, tasks: bundle, milestoneSkills },
    { includeSubtasks: true, includeDetails: true, locale },
  );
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
  const locale = useLocaleStore.getState().locale;
  const idSet = new Set(taskIds);
  const selected = tasks.filter((t) => idSet.has(t.id));
  if (selected.length === 0) return;
  const milestoneSkills = useMilestoneSkillStore.getState().items;
  const { roots, bundle } = collectShareTaskBundle(selected, tasks);
  const title =
    roots.length === 1 && roots[0]
      ? roots[0].title
      : locale === 'en'
        ? `Selected ${roots.length} tasks`
        : locale === 'ja'
          ? `選択中の ${roots.length} 件のタスク`
          : `已选 ${roots.length} 项任务`;
  const md = formatShareCleanMarkdown(
    { title, tasks: bundle, milestoneSkills },
    { includeSubtasks: true, includeDetails: true, locale },
  );
  const ok = await copyTextToClipboard(md);
  showNotice(
    ok ? tCtx().copiedSelectedToast(roots.length) : tCtx().copyFailedToast,
    ok ? 'success' : 'warning',
  );
}

export async function copyMilestoneMarkdownAction(
  project: string | undefined,
  workItem: string,
): Promise<void> {
  const { tasks, showNotice } = useTaskStore.getState();
  const locale = useLocaleStore.getState().locale;
  const milestoneSkills = useMilestoneSkillStore.getState().items;
  const normProject = normalizeProjectName(project)?.toLowerCase();
  const normWorkItem = workItem.trim().toLowerCase();
  const matching = tasks.filter((task) => {
    if (task.parentId) return false;
    if ((task.workItem ?? '').trim().toLowerCase() !== normWorkItem) return false;
    if (normProject && (task.project ?? '').trim().toLowerCase() !== normProject) return false;
    return true;
  });
  const { bundle } = collectShareTaskBundle(matching, tasks);
  const md = formatShareCleanMarkdown(
    {
      title: project ? `${project} · ${workItem}` : workItem,
      tasks: bundle,
      milestoneSkills,
    },
    { includeSubtasks: true, includeDetails: true, locale },
  );
  const ok = await copyTextToClipboard(md);
  showNotice(
    ok ? tCtx().copiedMilestoneToast(workItem) : tCtx().copyFailedToast,
    ok ? 'success' : 'warning',
  );
}

export async function copyProjectMarkdownAction(project: string): Promise<void> {
  const { tasks, showNotice } = useTaskStore.getState();
  const locale = useLocaleStore.getState().locale;
  const milestoneSkills = useMilestoneSkillStore.getState().items;
  const normProject = project.trim().toLowerCase();
  const matching = tasks.filter(
    (t) => !t.parentId && (t.project ?? '').trim().toLowerCase() === normProject,
  );
  const { bundle } = collectShareTaskBundle(matching, tasks);
  const md = formatShareCleanMarkdown(
    {
      title: project,
      tasks: bundle,
      milestoneSkills,
    },
    { includeSubtasks: true, includeDetails: true, locale },
  );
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
