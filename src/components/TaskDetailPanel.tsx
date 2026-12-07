import Image from '@tiptap/extension-image';
import Placeholder from '@tiptap/extension-placeholder';
import TaskItem from '@tiptap/extension-task-item';
import TaskList from '@tiptap/extension-task-list';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {
  Bold,
  Code,
  Download,
  FileCode2,
  FileText,
  Heading2,
  ImagePlus,
  Italic,
  List,
  ListTodo,
  Paperclip,
  Quote,
  X,
} from 'lucide-react';
import { type ChangeEvent, useCallback, useEffect, useRef, useState } from 'react';
import { editorHtmlToMarkdown, markdownToEditorHtml } from '@/domain/richMarkdown';
import {
  isImageAttachment,
  type ScheduleTask,
  type TaskAttachment,
  type UpdateTaskPatch,
} from '@/domain/task';
import { useI18n } from '@/i18n/useI18n';
import { storeTaskAttachmentFile } from '@/storage/markdownExportClient';
import { useTaskStore } from '@/store/useTaskStore';

interface TaskDetailPanelProps {
  task: ScheduleTask;
  onUpdateTask: (taskId: string, patch: UpdateTaskPatch) => void;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function TaskDetailPanel({ task, onUpdateTask }: TaskDetailPanelProps) {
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
  const latestMarkdownRef = useRef(task.details ?? '');
  const latestAttachmentsRef = useRef<TaskAttachment[]>(task.attachments ?? []);
  latestAttachmentsRef.current = task.attachments ?? [];

  const flushSave = useCallback(
    (markdown: string) => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      if (markdown.trim() !== (task.details ?? '').trim()) {
        onUpdateTask(task.id, { details: markdown });
      }
    },
    [onUpdateTask, task.details, task.id],
  );

  const scheduleSave = useCallback(
    (markdown: string) => {
      latestMarkdownRef.current = markdown;
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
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

  // Keep editor in sync if task.details changes externally (e.g. Undo or API refresh)
  useEffect(() => {
    const incoming = task.details ?? '';
    if (incoming.trim() === latestMarkdownRef.current.trim()) {
      return;
    }
    latestMarkdownRef.current = incoming;
    setRawDraft(incoming);
    if (editor && !editor.isFocused) {
      editor.commands.setContent(markdownToEditorHtml(incoming), { emitUpdate: false });
    }
  }, [editor, task.details]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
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

  const toolbarBtn = (active: boolean) =>
    `inline-flex h-6 w-6 items-center justify-center rounded-[5px] transition-colors ${
      active
        ? 'bg-accent text-accent-fg'
        : 'text-ink-secondary hover:bg-surface-hover hover:text-ink-primary'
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
      className={`mt-2.5 rounded-[var(--radius-control)] border bg-canvas/55 transition-colors sm:ml-6 ${
        isDragOver ? 'border-accent bg-progress-bg/30' : 'border-line'
      }`}
    >
      {/* Compact WYSIWYG toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-1 border-b border-line/80 px-2 py-1.5">
        <div className="flex flex-wrap items-center gap-0.5">
          {!sourceMode && editor && (
            <>
              <button
                type="button"
                onClick={() => editor.chain().focus().toggleBold().run()}
                title={t.details.bold}
                aria-label={t.details.bold}
                className={toolbarBtn(editor.isActive('bold'))}
              >
                <Bold className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => editor.chain().focus().toggleItalic().run()}
                title={t.details.italic}
                aria-label={t.details.italic}
                className={toolbarBtn(editor.isActive('italic'))}
              >
                <Italic className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => editor.chain().focus().toggleCode().run()}
                title={t.details.code}
                aria-label={t.details.code}
                className={toolbarBtn(editor.isActive('code'))}
              >
                <Code className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
                title={t.details.heading}
                aria-label={t.details.heading}
                className={toolbarBtn(editor.isActive('heading', { level: 2 }))}
              >
                <Heading2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => editor.chain().focus().toggleBulletList().run()}
                title={t.details.bulletList}
                aria-label={t.details.bulletList}
                className={toolbarBtn(editor.isActive('bulletList'))}
              >
                <List className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => editor.chain().focus().toggleTaskList().run()}
                title={t.details.taskList}
                aria-label={t.details.taskList}
                className={toolbarBtn(editor.isActive('taskList'))}
              >
                <ListTodo className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => editor.chain().focus().toggleBlockquote().run()}
                title={t.details.quote}
                aria-label={t.details.quote}
                className={toolbarBtn(editor.isActive('blockquote'))}
              >
                <Quote className="h-3.5 w-3.5" />
              </button>
              <span className="mx-1 h-3.5 w-px bg-line" aria-hidden="true" />
            </>
          )}

          <button
            type="button"
            disabled={uploading}
            onClick={() => imageInputRef.current?.click()}
            title={t.details.insertImage}
            aria-label={t.details.insertImage}
            className="inline-flex h-6 items-center gap-1 rounded-[5px] px-1.5 text-[11px] text-ink-secondary transition-colors hover:bg-surface-hover hover:text-ink-primary disabled:opacity-45"
          >
            <ImagePlus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            title={t.details.attachFile}
            aria-label={t.details.attachFile}
            className="inline-flex h-6 items-center gap-1 rounded-[5px] px-1.5 text-[11px] text-ink-secondary transition-colors hover:bg-surface-hover hover:text-ink-primary disabled:opacity-45"
          >
            <Paperclip className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <span className="hidden text-[10px] text-ink-muted md:inline">{t.details.pasteHint}</span>
          <button
            type="button"
            onClick={handleToggleSourceMode}
            title={t.details.toggleMarkdownSource}
            aria-pressed={sourceMode}
            className={`inline-flex h-6 items-center gap-1 rounded-[5px] border px-1.5 font-mono text-[10px] font-medium transition-colors ${
              sourceMode
                ? 'border-ink-primary bg-surface text-ink-primary'
                : 'border-line bg-surface text-ink-muted hover:border-line-strong hover:text-ink-primary'
            }`}
          >
            <FileCode2 className="h-3 w-3" />
            <span>MD</span>
          </button>
        </div>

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

      {/* Editor surface */}
      <div className="px-3 py-2.5">
        {sourceMode ? (
          <textarea
            value={rawDraft}
            onChange={(event) => {
              const next = event.target.value;
              setRawDraft(next);
              scheduleSave(next);
            }}
            onBlur={() => flushSave(rawDraft)}
            placeholder={t.details.sourcePlaceholder}
            rows={4}
            className="w-full resize-y bg-transparent font-mono text-[12px] leading-relaxed text-ink-primary placeholder:text-ink-muted focus:outline-none"
          />
        ) : (
          <div className="task-wysiwyg-editor">
            <EditorContent editor={editor} />
          </div>
        )}
      </div>

      {/* Attachments strip */}
      {attachments.length > 0 && (
        <div className="border-t border-line/80 px-3 py-2">
          <div className="mb-1.5 text-[11px] font-medium text-ink-muted">
            {t.details.attachmentsHeading(attachments.length)}
          </div>
          <div className="flex flex-wrap gap-2">
            {attachments.map((att) => {
              const isImg = isImageAttachment(att);
              return (
                <div
                  key={att.id}
                  className="group/att flex max-w-[230px] items-center gap-2 rounded-[var(--radius-control)] border border-line bg-surface px-2 py-1.5"
                >
                  {isImg ? (
                    <a
                      href={att.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-8 w-8 shrink-0 overflow-hidden rounded border border-line/80 bg-surface-subtle"
                    >
                      <img src={att.url} alt={att.name} className="h-full w-full object-cover" />
                    </a>
                  ) : (
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-line/80 bg-surface-subtle text-ink-secondary">
                      <FileText className="h-4 w-4" />
                    </span>
                  )}

                  <div className="min-w-0 flex-1">
                    <a
                      href={att.url}
                      download={att.name}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={t.details.downloadAttachmentAria(att.name)}
                      className="block truncate text-[11px] font-medium text-ink-primary hover:underline"
                    >
                      {att.name}
                    </a>
                    <div className="text-[10px] tabular-nums text-ink-muted">
                      {formatFileSize(att.size)}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-0.5">
                    <a
                      href={att.url}
                      download={att.name}
                      aria-label={t.details.downloadAttachmentAria(att.name)}
                      className="inline-flex h-6 w-6 items-center justify-center rounded text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink-primary"
                    >
                      <Download className="h-3 w-3" />
                    </a>
                    <button
                      type="button"
                      onClick={() => handleRemoveAttachment(att.id)}
                      aria-label={t.details.removeAttachmentAria(att.name)}
                      className="inline-flex h-6 w-6 items-center justify-center rounded text-ink-muted transition-colors hover:bg-overdue-bg hover:text-overdue-fg"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
