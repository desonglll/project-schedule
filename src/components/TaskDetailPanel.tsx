import Image from '@tiptap/extension-image';
import Placeholder from '@tiptap/extension-placeholder';
import TaskItem from '@tiptap/extension-task-item';
import TaskList from '@tiptap/extension-task-list';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {
  Bold,
  Code,
  FileCode2,
  FileText,
  Heading2,
  ImagePlus,
  Italic,
  List,
  ListTodo,
  Paperclip,
  Quote,
} from 'lucide-react';
import { type ChangeEvent, useCallback, useEffect, useRef, useState } from 'react';
import { editorHtmlToMarkdown, markdownToEditorHtml } from '@/domain/richMarkdown';
import {
  isImageAttachment,
  type ScheduleTask,
  type TaskAttachment,
  type TaskStatus,
  type UpdateTaskPatch,
} from '@/domain/task';
import { useI18n } from '@/i18n/useI18n';
import { isIosNativeApp, pickNativePhotoAsFile } from '@/native/capacitor';
import { storeTaskAttachmentFile } from '@/storage/markdownExportClient';
import { useTaskStore } from '@/store/useTaskStore';
import { ProjectPicker } from './ProjectPicker';
import { SubtaskList } from './SubtaskList';
import { TaskAttachmentStrip } from './TaskAttachmentStrip';
import { TaskPlanSection } from './TaskPlanSection';
import { TaskSkillsSection } from './TaskSkillsSection';
import { TaskStatusBadge } from './TaskStatusBadge';
import { WorkItemPicker } from './WorkItemPicker';

interface TaskDetailPanelProps {
  task: ScheduleTask;
  onUpdateTask: (taskId: string, patch: UpdateTaskPatch) => void;
  onSetStatus?: (taskId: string, status: TaskStatus) => void;
  isNestedSubtask?: boolean;
  layout?: 'row' | 'drawer';
}

export function TaskDetailPanel({
  task,
  onUpdateTask,
  onSetStatus,
  isNestedSubtask = false,
  layout = 'row',
}: TaskDetailPanelProps) {
  const { t } = useI18n();
  const syncMode = useTaskStore((state) => state.syncMode);
  const showNotice = useTaskStore((state) => state.showNotice);

  const [sourceMode, setSourceMode] = useState(false);
  const [rawDraft, setRawDraft] = useState(task.details ?? '');
  const [isDragOver, setIsDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);

  const imageInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const saveTimerRef = useRef<number | null>(null);
  const pendingSaveRef = useRef<{ taskId: string; markdown: string } | null>(null);
  const onUpdateTaskRef = useRef(onUpdateTask);
  onUpdateTaskRef.current = onUpdateTask;
  const rawTextareaFocusedRef = useRef(false);
  const latestMarkdownRef = useRef(task.details ?? '');
  const latestAttachmentsRef = useRef<TaskAttachment[]>(task.attachments ?? []);
  latestAttachmentsRef.current = task.attachments ?? [];

  const flushSave = useCallback(
    (markdown: string) => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      pendingSaveRef.current = null;
      if (markdown.trim() !== (task.details ?? '').trim()) {
        onUpdateTask(task.id, { details: markdown });
      }
    },
    [onUpdateTask, task.details, task.id],
  );

  const scheduleSave = useCallback(
    (markdown: string) => {
      latestMarkdownRef.current = markdown;
      pendingSaveRef.current = { taskId: task.id, markdown };
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        pendingSaveRef.current = null;
        onUpdateTask(task.id, { details: markdown });
      }, 320);
    },
    [onUpdateTask, task.id],
  );

  const handleAttachFilesRef = useRef<(files: File[]) => Promise<void>>(async () => {});

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        link: { openOnClick: false },
      }),
      Image.configure({ allowBase64: true }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Placeholder.configure({
        placeholder: t.details.placeholder,
      }),
    ],
    content: markdownToEditorHtml(task.details ?? ''),
    editorProps: {
      handlePaste: (_view, event) => {
        const files = Array.from(event.clipboardData?.files ?? []);
        if (files.length === 0) {
          return false;
        }
        event.preventDefault();
        void handleAttachFilesRef.current(files);
        return true;
      },
      handleDrop: (_view, event) => {
        const files = Array.from(event.dataTransfer?.files ?? []);
        if (files.length === 0) {
          return false;
        }
        event.preventDefault();
        setIsDragOver(false);
        void handleAttachFilesRef.current(files);
        return true;
      },
    },
    onUpdate: ({ editor: activeEditor }) => {
      const md = editorHtmlToMarkdown(activeEditor.getHTML());
      setRawDraft(md);
      scheduleSave(md);
    },
    onBlur: ({ editor: activeEditor }) => {
      const md = editorHtmlToMarkdown(activeEditor.getHTML());
      flushSave(md);
    },
  });

  const handleAttachFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0) {
        return;
      }
      setUploading(true);
      try {
        const created: TaskAttachment[] = [];
        for (const file of files) {
          const att = await storeTaskAttachmentFile(file, syncMode === 'api');
          created.push(att);
        }

        const nextAttachments = [...latestAttachmentsRef.current, ...created];
        let nextDetails = latestMarkdownRef.current;

        if (editor && !sourceMode) {
          const chain = editor.chain().focus();
          for (const att of created) {
            if (isImageAttachment(att)) {
              chain.setImage({ src: att.url, alt: att.name });
            }
          }
          chain.run();
          nextDetails = editorHtmlToMarkdown(editor.getHTML());
        } else {
          const imageLines = created
            .filter(isImageAttachment)
            .map((att) => `![${att.name}](${att.url})`);
          if (imageLines.length > 0) {
            nextDetails = [nextDetails.trim(), ...imageLines].filter(Boolean).join('\n\n');
            setRawDraft(nextDetails);
          }
        }

        latestMarkdownRef.current = nextDetails;
        onUpdateTask(task.id, { details: nextDetails, attachments: nextAttachments });
      } catch {
        showNotice(t.details.uploadFailed, 'warning');
      } finally {
        setUploading(false);
      }
    },
    [editor, onUpdateTask, showNotice, sourceMode, syncMode, t.details.uploadFailed, task.id],
  );

  handleAttachFilesRef.current = handleAttachFiles;

  useEffect(() => {
    const incoming = task.details ?? '';
    if (incoming.trim() === latestMarkdownRef.current.trim()) {
      return;
    }
    if (sourceMode && rawTextareaFocusedRef.current) {
      return;
    }
    latestMarkdownRef.current = incoming;
    setRawDraft(incoming);
    if (editor && !editor.isFocused) {
      editor.commands.setContent(markdownToEditorHtml(incoming), { emitUpdate: false });
    }
  }, [editor, sourceMode, task.details]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      if (pendingSaveRef.current) {
        const pending = pendingSaveRef.current;
        pendingSaveRef.current = null;
        onUpdateTaskRef.current(pending.taskId, { details: pending.markdown });
      }
    };
  }, []);

  const handleToggleSourceMode = () => {
    if (sourceMode) {
      if (editor) {
        editor.commands.setContent(markdownToEditorHtml(rawDraft), { emitUpdate: false });
      }
      flushSave(rawDraft);
      setSourceMode(false);
    } else {
      const currentMd = editor ? editorHtmlToMarkdown(editor.getHTML()) : rawDraft;
      setRawDraft(currentMd);
      latestMarkdownRef.current = currentMd;
      setSourceMode(true);
    }
  };

  const handleFileInput = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length > 0) {
      void handleAttachFiles(files);
    }
  };

  const handleRemoveAttachment = (attId: string) => {
    const target = (task.attachments ?? []).find((a) => a.id === attId);
    const nextAttachments = (task.attachments ?? []).filter((a) => a.id !== attId);
    let nextDetails = latestMarkdownRef.current;

    if (target) {
      const escapedUrl = target.url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      nextDetails = nextDetails
        .replace(new RegExp(`!\\[[^\\]]*\\]\\(${escapedUrl}\\)\\n?`, 'g'), '')
        .trim();
      latestMarkdownRef.current = nextDetails;
      setRawDraft(nextDetails);
      if (editor) {
        editor.commands.setContent(markdownToEditorHtml(nextDetails), { emitUpdate: false });
      }
    }

    onUpdateTask(task.id, { details: nextDetails, attachments: nextAttachments });
  };

  const attachments = task.attachments ?? [];

  const ghostToolBtn = (active: boolean) =>
    `inline-flex h-6 w-6 items-center justify-center rounded-[var(--radius-control)] transition-colors ${
      active
        ? 'bg-surface-hover text-ink-primary'
        : 'text-ink-muted hover:bg-surface-hover hover:text-ink-primary'
    }`;

  return (
    <section
      aria-label={t.details.placeholder}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes('Files')) {
          event.preventDefault();
          setIsDragOver(true);
        }
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={(event) => {
        const files = Array.from(event.dataTransfer.files);
        if (files.length > 0) {
          event.preventDefault();
          setIsDragOver(false);
          void handleAttachFiles(files);
        }
      }}
      data-no-marquee="true"
      className={isNestedSubtask || layout === 'drawer' ? '' : 'mt-2.5 pl-0 sm:pl-7 md:pl-[30px]'}
    >
      <div
        className={`transition-colors ${
          isNestedSubtask
            ? 'space-y-2'
            : layout === 'drawer'
              ? 'space-y-4'
              : 'space-y-3 border-t border-line/60 pt-3'
        } ${
          isDragOver
            ? 'rounded-[var(--radius-control)] bg-progress-bg/25 p-2 ring-1 ring-accent/40'
            : ''
        }`}
      >
        {!isNestedSubtask && (
          <>
            {/* 0. Status (in row layout) + Project group & optional parent work item assignment */}
            <div className="flex flex-wrap items-center gap-1.5">
              {layout === 'row' && onSetStatus && (
                <>
                  <TaskStatusBadge
                    status={task.status}
                    onChange={(nextStatus) => onSetStatus(task.id, nextStatus)}
                  />
                  <span className="mx-0.5 h-3.5 w-px bg-line/80" aria-hidden="true" />
                </>
              )}
              <ProjectPicker
                value={task.project}
                onChange={(nextProject) => onUpdateTask(task.id, { project: nextProject ?? null })}
                align="left"
                size="detail"
              />
              <span className="text-[var(--text-micro)] text-ink-muted/60" aria-hidden="true">
                /
              </span>
              <WorkItemPicker
                project={task.project}
                value={task.workItem}
                onChange={(nextWorkItem) =>
                  onUpdateTask(task.id, { workItem: nextWorkItem ?? null })
                }
                align="left"
                size="detail"
              />
            </div>

            {/* 1. First-class child subtasks (5-state + Markdown details + deadlines) */}
            <SubtaskList
              parentTask={task}
              renderChildDetail={(childTask) => (
                <TaskDetailPanel task={childTask} onUpdateTask={onUpdateTask} isNestedSubtask />
              )}
            />
          </>
        )}

        {/* 1.5. Milestone-inherited & task-level AI Skills / execution rules */}
        <TaskSkillsSection task={task} onUpdateTask={onUpdateTask} />

        {/* 2. Borderless Things / Linear-style WYSIWYG Markdown Notes */}
        <div className={`group/notes ${isNestedSubtask ? '' : 'border-t border-line/55 pt-2.5'}`}>
          {!isNestedSubtask && (
            <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-ink-muted">
              <FileText className="h-3 w-3 shrink-0" />
              <span>{t.details.notesLabel}</span>
            </div>
          )}
          {sourceMode ? (
            <textarea
              value={rawDraft}
              onChange={(event) => {
                const next = event.target.value;
                setRawDraft(next);
                scheduleSave(next);
              }}
              onFocus={() => {
                rawTextareaFocusedRef.current = true;
              }}
              onBlur={() => {
                rawTextareaFocusedRef.current = false;
                flushSave(rawDraft);
              }}
              placeholder={t.details.sourcePlaceholder}
              rows={3}
              className="w-full resize-y bg-transparent font-mono text-[var(--text-caption)] leading-relaxed text-ink-primary placeholder:text-ink-muted/75 focus:outline-none"
            />
          ) : (
            <div className="task-wysiwyg-editor">
              <EditorContent editor={editor} />
            </div>
          )}

          {/* On-demand bottom utility bar: 0px idle whitespace on desktop, always reachable on touch */}
          <div className="touch-expand-grid grid grid-rows-[0fr] opacity-0 transition-[grid-template-rows,opacity] duration-150 ease-[var(--ease-spring)] group-focus-within/notes:grid-rows-[1fr] group-focus-within/notes:opacity-100 group-hover/notes:grid-rows-[1fr] group-hover/notes:opacity-100">
            <div className="overflow-hidden">
              <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex flex-wrap items-center gap-0.5">
                  {!sourceMode && editor && (
                    <>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => editor.chain().focus().toggleBold().run()}
                        title={t.details.bold}
                        aria-label={t.details.bold}
                        className={ghostToolBtn(editor.isActive('bold'))}
                      >
                        <Bold className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => editor.chain().focus().toggleItalic().run()}
                        title={t.details.italic}
                        aria-label={t.details.italic}
                        className={ghostToolBtn(editor.isActive('italic'))}
                      >
                        <Italic className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => editor.chain().focus().toggleCode().run()}
                        title={t.details.code}
                        aria-label={t.details.code}
                        className={ghostToolBtn(editor.isActive('code'))}
                      >
                        <Code className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
                        title={t.details.heading}
                        aria-label={t.details.heading}
                        className={ghostToolBtn(editor.isActive('heading', { level: 2 }))}
                      >
                        <Heading2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => editor.chain().focus().toggleBulletList().run()}
                        title={t.details.bulletList}
                        aria-label={t.details.bulletList}
                        className={ghostToolBtn(editor.isActive('bulletList'))}
                      >
                        <List className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => editor.chain().focus().toggleTaskList().run()}
                        title={t.details.taskList}
                        aria-label={t.details.taskList}
                        className={ghostToolBtn(editor.isActive('taskList'))}
                      >
                        <ListTodo className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => editor.chain().focus().toggleBlockquote().run()}
                        title={t.details.quote}
                        aria-label={t.details.quote}
                        className={ghostToolBtn(editor.isActive('blockquote'))}
                      >
                        <Quote className="h-3.5 w-3.5" />
                      </button>
                      <span className="mx-1 h-3 w-px bg-line" aria-hidden="true" />
                    </>
                  )}

                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => {
                      if (isIosNativeApp()) {
                        void pickNativePhotoAsFile().then((file) => {
                          if (file) {
                            void handleAttachFiles([file]);
                          }
                        });
                        return;
                      }
                      imageInputRef.current?.click();
                    }}
                    title={t.details.insertImage}
                    aria-label={t.details.insertImage}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-[5px] text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink-primary disabled:opacity-45"
                  >
                    <ImagePlus className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => fileInputRef.current?.click()}
                    title={t.details.attachFile}
                    aria-label={t.details.attachFile}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-[5px] text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink-primary disabled:opacity-45"
                  >
                    <Paperclip className="h-3.5 w-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleToggleSourceMode}
                  title={t.details.toggleMarkdownSource}
                  aria-pressed={sourceMode}
                  className={`inline-flex h-5 items-center gap-1 rounded-[var(--radius-control)] px-1.5 font-mono text-[var(--text-micro)] transition-colors ${
                    sourceMode
                      ? 'bg-surface-hover font-medium text-ink-primary'
                      : 'text-ink-muted hover:bg-surface-hover hover:text-ink-primary'
                  }`}
                >
                  <FileCode2 className="h-3 w-3" />
                  <span>MD</span>
                </button>

                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handleFileInput}
                  className="hidden"
                />
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  onChange={handleFileInput}
                  className="hidden"
                />
              </div>
            </div>
          </div>
        </div>

        {/* 2.5. Dedicated AI Development Execution Plan module */}
        <TaskPlanSection task={task} onUpdateTask={onUpdateTask} />

        {/* 3. Attachments strip (shown only when attachments exist) */}
        <TaskAttachmentStrip attachments={attachments} onRemove={handleRemoveAttachment} />
      </div>
    </section>
  );
}
