import {
  Copy,
  CopyPlus,
  FileCode2,
  FileText,
  Hash,
  Pencil,
  Share2,
  Sparkles,
  Trash2,
  Type,
} from 'lucide-react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import type { ScheduleTask } from '@/domain/task';
import { getMessages } from '@/i18n';
import {
  type ContextMenuItem,
  shouldBypassCustomContextMenu,
  useContextMenuStore,
} from '@/store/useContextMenuStore';
import { useLocaleStore } from '@/store/useLocaleStore';
import {
  copyMilestoneMarkdownAction,
  copyMilestonePlainTextAction,
  copyMilestoneTitlesAction,
  copyMultipleTasksMarkdownAction,
  copyMultipleTasksPlainTextAction,
  copyMultipleTaskTitlesAction,
  copyProjectMarkdownAction,
  copyProjectPlainTextAction,
  copyProjectTitlesAction,
  copyTaskIdAction,
  copyTaskMarkdownAction,
  copyTaskPlainTextAction,
  copyTaskTitleAction,
  duplicateMilestoneAction,
  duplicateMultipleTasksAction,
  duplicateProjectAction,
  duplicateSingleTaskAction,
  openShareModalForMilestone,
  openShareModalForProject,
  openShareModalForTask,
  openShareModalForTasks,
} from './entityCopyActions';

function getCtxMessages() {
  return getMessages(useLocaleStore.getState().locale).contextMenu;
}

export function openTaskContextMenu(
  event: ReactMouseEvent,
  options: {
    task: ScheduleTask;
    isExpanded?: boolean;
    multiSelectedIds?: ReadonlySet<string>;
    onToggleExpand?: () => void;
    onDelete?: () => void;
  },
): void {
  if (shouldBypassCustomContextMenu(event)) return;
  event.preventDefault();
  event.stopPropagation();

  const { task, isExpanded, multiSelectedIds, onToggleExpand, onDelete } = options;
  const ctx = getCtxMessages();
  const shortId = task.id.length > 10 ? task.id.slice(0, 8) : task.id;
  const items: ContextMenuItem[] = [];

  const isPartOfMulti = Boolean(
    multiSelectedIds && multiSelectedIds.size > 1 && multiSelectedIds.has(task.id),
  );
  if (isPartOfMulti && multiSelectedIds) {
    const selectedIds = [...multiSelectedIds];
    items.push(
      {
        id: 'share-multi',
        label: ctx.shareSelected(selectedIds.length),
        icon: <Share2 className="h-3.5 w-3.5" />,
        onSelect: () => openShareModalForTasks(selectedIds),
      },
      {
        id: 'copy-multi-title',
        label: ctx.copySelectedTitlesOnly(selectedIds.length),
        icon: <Type className="h-3.5 w-3.5" />,
        onSelect: () => void copyMultipleTaskTitlesAction(selectedIds),
      },
      {
        id: 'copy-multi-plain',
        label: ctx.copySelectedPlainText(selectedIds.length),
        icon: <Copy className="h-3.5 w-3.5" />,
        onSelect: () => void copyMultipleTasksPlainTextAction(selectedIds),
      },
      {
        id: 'copy-multi-md',
        label: ctx.copySelectedMarkdown(selectedIds.length),
        icon: <FileCode2 className="h-3.5 w-3.5" />,
        onSelect: () => void copyMultipleTasksMarkdownAction(selectedIds),
      },
      {
        id: 'dup-multi',
        label: ctx.duplicateSelected(selectedIds.length),
        icon: <CopyPlus className="h-3.5 w-3.5" />,
        onSelect: () => duplicateMultipleTasksAction(selectedIds),
      },
    );
  }

  items.push(
    {
      id: 'share-task',
      label: ctx.shareTask,
      icon: <Share2 className="h-3.5 w-3.5" />,
      dividerBefore: isPartOfMulti,
      onSelect: () => openShareModalForTask(task),
    },
    {
      id: 'copy-task-title',
      label: ctx.copyTitleOnly,
      icon: <Type className="h-3.5 w-3.5" />,
      onSelect: () => void copyTaskTitleAction(task),
    },
    {
      id: 'copy-task-plain',
      label: ctx.copyPlainText,
      icon: <Copy className="h-3.5 w-3.5" />,
      onSelect: () => void copyTaskPlainTextAction(task),
    },
    {
      id: 'copy-task-md',
      label: ctx.copyMarkdown,
      icon: <FileCode2 className="h-3.5 w-3.5" />,
      onSelect: () => void copyTaskMarkdownAction(task),
    },
    {
      id: 'copy-task-id',
      label: ctx.copyId,
      hint: shortId,
      icon: <Hash className="h-3.5 w-3.5" />,
      onSelect: () => void copyTaskIdAction(task),
    },
    {
      id: 'dup-task',
      label: ctx.duplicateTask,
      icon: <CopyPlus className="h-3.5 w-3.5" />,
      onSelect: () => duplicateSingleTaskAction(task),
    },
  );

  if (onToggleExpand) {
    items.push({
      id: 'toggle-expand',
      label: isExpanded ? ctx.collapseDetails : ctx.expandDetails,
      icon: <FileText className="h-3.5 w-3.5" />,
      dividerBefore: true,
      onSelect: onToggleExpand,
    });
  }

  if (onDelete) {
    items.push({
      id: 'delete-task',
      label: ctx.deleteTask,
      icon: <Trash2 className="h-3.5 w-3.5" />,
      danger: true,
      dividerBefore: !onToggleExpand,
      onSelect: onDelete,
    });
  }

  useContextMenuStore.getState().openMenu({
    x: event.clientX,
    y: event.clientY,
    header: task.title,
    items,
  });
}

export function openMilestoneContextMenu(
  event: ReactMouseEvent,
  options: {
    project?: string;
    workItem: string;
    onOpenSkills?: () => void;
    onOpenManage?: () => void;
  },
): void {
  if (shouldBypassCustomContextMenu(event)) return;
  event.preventDefault();
  event.stopPropagation();

  const { project, workItem, onOpenSkills, onOpenManage } = options;
  const ctx = getCtxMessages();
  const items: ContextMenuItem[] = [
    {
      id: 'share-milestone',
      label: ctx.shareMilestone,
      icon: <Share2 className="h-3.5 w-3.5" />,
      onSelect: () => openShareModalForMilestone(project, workItem),
    },
    {
      id: 'copy-milestone-titles',
      label: ctx.copyMilestoneTitlesOnly,
      icon: <Type className="h-3.5 w-3.5" />,
      onSelect: () => void copyMilestoneTitlesAction(project, workItem),
    },
    {
      id: 'copy-milestone-plain',
      label: ctx.copyMilestonePlainText,
      icon: <Copy className="h-3.5 w-3.5" />,
      onSelect: () => void copyMilestonePlainTextAction(project, workItem),
    },
    {
      id: 'copy-milestone-md',
      label: ctx.copyMilestoneMarkdown,
      icon: <FileCode2 className="h-3.5 w-3.5" />,
      onSelect: () => void copyMilestoneMarkdownAction(project, workItem),
    },
    {
      id: 'dup-milestone',
      label: ctx.duplicateMilestone,
      icon: <CopyPlus className="h-3.5 w-3.5" />,
      onSelect: () => duplicateMilestoneAction(project, workItem),
    },
  ];

  if (onOpenSkills) {
    items.push({
      id: 'milestone-skills',
      label: ctx.configureSkills,
      icon: <Sparkles className="h-3.5 w-3.5" />,
      dividerBefore: true,
      onSelect: onOpenSkills,
    });
  }
  if (onOpenManage) {
    items.push({
      id: 'edit-milestone',
      label: ctx.editMilestone,
      icon: <Pencil className="h-3.5 w-3.5" />,
      dividerBefore: !onOpenSkills,
      onSelect: onOpenManage,
    });
  }

  useContextMenuStore.getState().openMenu({
    x: event.clientX,
    y: event.clientY,
    header: project ? `${project} / ${workItem}` : workItem,
    items,
  });
}

export function openProjectContextMenu(
  event: ReactMouseEvent,
  options: {
    project: string;
    onOpenManage?: () => void;
  },
): void {
  if (shouldBypassCustomContextMenu(event)) return;
  event.preventDefault();
  event.stopPropagation();

  const { project, onOpenManage } = options;
  const ctx = getCtxMessages();
  const items: ContextMenuItem[] = [
    {
      id: 'share-project',
      label: ctx.shareProject,
      icon: <Share2 className="h-3.5 w-3.5" />,
      onSelect: () => openShareModalForProject(project),
    },
    {
      id: 'copy-project-titles',
      label: ctx.copyProjectTitlesOnly,
      icon: <Type className="h-3.5 w-3.5" />,
      onSelect: () => void copyProjectTitlesAction(project),
    },
    {
      id: 'copy-project-plain',
      label: ctx.copyProjectPlainText,
      icon: <Copy className="h-3.5 w-3.5" />,
      onSelect: () => void copyProjectPlainTextAction(project),
    },
    {
      id: 'copy-project-md',
      label: ctx.copyProjectMarkdown,
      icon: <FileCode2 className="h-3.5 w-3.5" />,
      onSelect: () => void copyProjectMarkdownAction(project),
    },
    {
      id: 'dup-project',
      label: ctx.duplicateProject,
      icon: <CopyPlus className="h-3.5 w-3.5" />,
      onSelect: () => duplicateProjectAction(project),
    },
  ];

  if (onOpenManage) {
    items.push({
      id: 'edit-project',
      label: ctx.editProject,
      icon: <Pencil className="h-3.5 w-3.5" />,
      dividerBefore: true,
      onSelect: onOpenManage,
    });
  }

  useContextMenuStore.getState().openMenu({
    x: event.clientX,
    y: event.clientY,
    header: project,
    items,
  });
}
