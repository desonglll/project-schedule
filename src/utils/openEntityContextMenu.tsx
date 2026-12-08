import {
  CheckSquare,
  Copy,
  CopyPlus,
  FileCode2,
  FileText,
  Hash,
  ListTree,
  MessageSquareText,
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
  type TitleCopyMode,
} from './entityCopyActions';

function getCtxMessages() {
  return getMessages(useLocaleStore.getState().locale).contextMenu;
}

function buildCopySubmenuItems(options: {
  prefix: string;
  onCopyTitleMode: (mode: TitleCopyMode) => void;
  onCopyRichPlainText: () => void;
  onCopyCompactMarkdown: () => void;
  copyId?: { shortId: string; onSelect: () => void };
}): ContextMenuItem[] {
  const ctx = getCtxMessages();
  const { prefix, onCopyTitleMode, onCopyRichPlainText, onCopyCompactMarkdown, copyId } = options;

  const items: ContextMenuItem[] = [
    {
      id: `${prefix}-plain-l1`,
      label: ctx.copyLevel1Plain,
      icon: <Type className="h-3.5 w-3.5" />,
      onSelect: () => onCopyTitleMode('plain-l1'),
    },
    {
      id: `${prefix}-plain-l12`,
      label: ctx.copyLevel12Plain,
      icon: <ListTree className="h-3.5 w-3.5" />,
      onSelect: () => onCopyTitleMode('plain-l12'),
    },
    {
      id: `${prefix}-md-checkbox`,
      label: ctx.copyCheckboxSubmenu,
      icon: <CheckSquare className="h-3.5 w-3.5" />,
      children: [
        {
          id: `${prefix}-md-l1`,
          label: ctx.copyCheckboxLevel1,
          hint: '- [ ]',
          onSelect: () => onCopyTitleMode('md-l1'),
        },
        {
          id: `${prefix}-md-l12`,
          label: ctx.copyCheckboxLevel12,
          hint: '↳',
          onSelect: () => onCopyTitleMode('md-l12'),
        },
      ],
    },
    {
      id: `${prefix}-rich-plain`,
      label: ctx.copyRichPlainText,
      icon: <MessageSquareText className="h-3.5 w-3.5" />,
      dividerBefore: true,
      onSelect: onCopyRichPlainText,
    },
    {
      id: `${prefix}-compact-md`,
      label: ctx.copyCompactMarkdown,
      icon: <FileCode2 className="h-3.5 w-3.5" />,
      onSelect: onCopyCompactMarkdown,
    },
  ];

  if (copyId) {
    items.push({
      id: `${prefix}-id`,
      label: ctx.copyId,
      hint: copyId.shortId,
      icon: <Hash className="h-3.5 w-3.5" />,
      dividerBefore: true,
      onSelect: copyId.onSelect,
    });
  }

  return items;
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
        id: 'copy-multi-menu',
        label: ctx.copySelectedMenuLabel(selectedIds.length),
        icon: <Copy className="h-3.5 w-3.5" />,
        children: buildCopySubmenuItems({
          prefix: 'multi',
          onCopyTitleMode: (mode) => void copyMultipleTaskTitlesAction(selectedIds, mode),
          onCopyRichPlainText: () => void copyMultipleTasksPlainTextAction(selectedIds),
          onCopyCompactMarkdown: () => void copyMultipleTasksMarkdownAction(selectedIds),
        }),
      },
      {
        id: 'share-multi',
        label: ctx.shareSelected(selectedIds.length),
        icon: <Share2 className="h-3.5 w-3.5" />,
        onSelect: () => openShareModalForTasks(selectedIds),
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
      id: 'copy-task-menu',
      label: isPartOfMulti ? ctx.copyCurrentTaskMenuLabel : ctx.copyMenuLabel,
      icon: <Copy className="h-3.5 w-3.5" />,
      dividerBefore: isPartOfMulti,
      children: buildCopySubmenuItems({
        prefix: 'task',
        onCopyTitleMode: (mode) => void copyTaskTitleAction(task, mode),
        onCopyRichPlainText: () => void copyTaskPlainTextAction(task),
        onCopyCompactMarkdown: () => void copyTaskMarkdownAction(task),
        copyId: { shortId, onSelect: () => void copyTaskIdAction(task) },
      }),
    },
    {
      id: 'share-task',
      label: ctx.shareTask,
      icon: <Share2 className="h-3.5 w-3.5" />,
      onSelect: () => openShareModalForTask(task),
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
      id: 'copy-milestone-menu',
      label: ctx.copyMilestoneMenuLabel,
      icon: <Copy className="h-3.5 w-3.5" />,
      children: buildCopySubmenuItems({
        prefix: 'milestone',
        onCopyTitleMode: (mode) => void copyMilestoneTitlesAction(project, workItem, mode),
        onCopyRichPlainText: () => void copyMilestonePlainTextAction(project, workItem),
        onCopyCompactMarkdown: () => void copyMilestoneMarkdownAction(project, workItem),
      }),
    },
    {
      id: 'share-milestone',
      label: ctx.shareMilestone,
      icon: <Share2 className="h-3.5 w-3.5" />,
      onSelect: () => openShareModalForMilestone(project, workItem),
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
      id: 'copy-project-menu',
      label: ctx.copyProjectMenuLabel,
      icon: <Copy className="h-3.5 w-3.5" />,
      children: buildCopySubmenuItems({
        prefix: 'project',
        onCopyTitleMode: (mode) => void copyProjectTitlesAction(project, mode),
        onCopyRichPlainText: () => void copyProjectPlainTextAction(project),
        onCopyCompactMarkdown: () => void copyProjectMarkdownAction(project),
      }),
    },
    {
      id: 'share-project',
      label: ctx.shareProject,
      icon: <Share2 className="h-3.5 w-3.5" />,
      onSelect: () => openShareModalForProject(project),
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
