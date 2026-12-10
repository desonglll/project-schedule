import Placeholder from '@tiptap/extension-placeholder';
import TaskItem from '@tiptap/extension-task-item';
import TaskList from '@tiptap/extension-task-list';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {
  Bold,
  Check,
  ChevronRight,
  ClipboardList,
  Code,
  Copy,
  FileCode2,
  Heading2,
  Italic,
  List,
  ListTodo,
  Quote,
  Sparkles,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { editorHtmlToMarkdown, markdownToEditorHtml } from '@/domain/richMarkdown';
import type { ScheduleTask, UpdateTaskPatch } from '@/domain/task';
import { useI18n } from '@/i18n/useI18n';
import { copyTextToClipboard } from '@/utils/clipboard';

interface TaskPlanSectionProps {
  task: ScheduleTask;
  onUpdateTask: (taskId: string, patch: UpdateTaskPatch) => void;
}

/**
 * Dedicated AI Development Plan module for a task.
 * Keeps detailed technical implementation plans (architecture, file changes,
 * step-by-step execution & verification checklists) cleanly separated from
 * task context/notes (`task.details`).
 */
export function TaskPlanSection({ task, onUpdateTask }: TaskPlanSectionProps) {
  const { t } = useI18n();
  const hasPlan = Boolean(task.plan?.trim());

  const [open, setOpen] = useState(hasPlan);
  const [sourceMode, setSourceMode] = useState(false);
  const [rawDraft, setRawDraft] = useState(task.plan ?? '');
  const [copied, setCopied] = useState(false);

  const saveTimerRef = useRef<number | null>(null);
  const rawTextareaFocusedRef = useRef(false);
  const latestMarkdownRef = useRef(task.plan ?? '');

  // Auto-open when external AI / CLI writes a plan onto a previously empty task
  const prevHasPlanRef = useRef(hasPlan);
  useEffect(() => {
    if (!prevHasPlanRef.current && hasPlan) {
      setOpen(true);
    }
    prevHasPlanRef.current = hasPlan;
  }, [hasPlan]);

  const pendingSaveRef = useRef<{ taskId: string; markdown: string } | null>(null);
  const onUpdateTaskRef = useRef(onUpdateTask);
  onUpdateTaskRef.current = onUpdateTask;

  const flushSave = useCallback(
    (markdown: string) => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      pendingSaveRef.current = null;
      if (markdown.trim() !== (task.plan ?? '').trim()) {
        onUpdateTask(task.id, { plan: markdown });
      }
    },
    [onUpdateTask, task.id, task.plan],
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
        onUpdateTask(task.id, { plan: markdown });
      }, 320);
    },
    [onUpdateTask, task.id],
  );

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        link: { openOnClick: false },
      }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Placeholder.configure({
        placeholder: t.details.planPlaceholder,
      }),
    ],
    content: markdownToEditorHtml(task.plan ?? ''),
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

  useEffect(() => {
    const incoming = task.plan ?? '';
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
  }, [editor, sourceMode, task.plan]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      if (pendingSaveRef.current) {
        const pending = pendingSaveRef.current;
        pendingSaveRef.current = null;
        onUpdateTaskRef.current(pending.taskId, { plan: pending.markdown });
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

  const handleInsertTemplate = () => {
    const tpl = t.details.planTemplate;
    setOpen(true);
    setRawDraft(tpl);
    latestMarkdownRef.current = tpl;
    if (editor && !sourceMode) {
      editor.commands.setContent(markdownToEditorHtml(tpl), { emitUpdate: false });
      editor.commands.focus('end');
    }
    onUpdateTask(task.id, { plan: tpl });
  };

  const handleCopyPlan = async () => {
    const md = (sourceMode ? rawDraft : latestMarkdownRef.current).trim();
    if (!md) return;
    const ok = await copyTextToClipboard(md);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  };

  const ghostToolBtn = (active: boolean) =>
    `inline-flex h-6 w-6 items-center justify-center rounded-[var(--radius-control)] transition-colors ${
      active
        ? 'bg-surface-hover text-ink-primary'
        : 'text-ink-muted hover:bg-surface-hover hover:text-ink-primary'
    }`;

  return (
    <div
      className={`rounded-[var(--radius-control)] border transition-colors ${
        hasPlan || open
          ? 'border-line/85 bg-surface-subtle/40'
          : 'border-dashed border-line/70 bg-surface-subtle/20 hover:border-line-strong'
      }`}
    >
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5">
        <button
          type="button"
          onClick={() => {
            const next = !open;
            setOpen(next);
            if (next && !sourceMode) {
              window.requestAnimationFrame(() => editor?.commands.focus('end'));
            }
          }}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-[12px] text-ink-secondary transition-colors hover:text-ink-primary"
        >
          <ChevronRight
            className={`h-3.5 w-3.5 shrink-0 text-ink-muted transition-transform duration-150 ${
              open ? 'rotate-90' : ''
            }`}
          />
          <ClipboardList
            className={`h-3.5 w-3.5 shrink-0 ${hasPlan ? 'text-accent' : 'text-ink-muted'}`}
          />
          <span className={`font-medium ${hasPlan ? 'text-ink-primary' : 'text-ink-secondary'}`}>
            {t.details.planLabel}
          </span>
          {!hasPlan && !open && (
            <span className="truncate text-[11px] text-ink-muted">{t.details.planEmptyHint}</span>
          )}
          {hasPlan && (
            <span className="inline-flex shrink-0 items-center rounded-full bg-accent/12 px-1.5 py-px font-mono text-[10px] font-medium text-accent">
              AI Plan
            </span>
          )}
        </button>

        <div className="flex shrink-0 items-center gap-1">
          {!hasPlan && (
            <button
              type="button"
              onClick={handleInsertTemplate}
              title={t.details.planInsertTemplate}
              className="inline-flex h-5 items-center gap-1 rounded-[var(--radius-control)] px-1.5 text-[11px] text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink-primary"
            >
              <Sparkles className="h-3 w-3" />
              <span>{t.details.planInsertTemplate}</span>
            </button>
          )}
          {hasPlan && (
            <button
              type="button"
              onClick={() => void handleCopyPlan()}
              title={t.details.planCopy}
              aria-label={t.details.planCopy}
              className="inline-flex h-5 items-center gap-1 rounded-[var(--radius-control)] px-1.5 text-[11px] text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink-primary"
            >
              {copied ? <Check className="h-3 w-3 text-done-fg" /> : <Copy className="h-3 w-3" />}
              <span className="hidden sm:inline">
                {copied ? t.details.planCopied : t.details.planCopy}
              </span>
            </button>
          )}
          {open && (
            <button
              type="button"
              onClick={handleToggleSourceMode}
              title={t.details.toggleMarkdownSource}
              aria-pressed={sourceMode}
              className={`inline-flex h-5 items-center gap-1 rounded-[var(--radius-control)] px-1.5 font-mono text-[11px] transition-colors ${
                sourceMode
                  ? 'bg-surface-hover font-medium text-ink-primary'
                  : 'text-ink-muted hover:bg-surface-hover hover:text-ink-primary'
              }`}
            >
              <FileCode2 className="h-3 w-3" />
              <span>MD</span>
            </button>
          )}
        </div>
      </div>

      {/* Expandable Plan Markdown editor */}
      {open && (
        <div className="group/plan border-t border-line/60 px-2.5 pb-2.5 pt-2">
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
              placeholder={t.details.planSourcePlaceholder}
              rows={6}
              className="w-full resize-y bg-transparent font-mono text-[var(--text-caption)] leading-relaxed text-ink-primary placeholder:text-ink-muted/75 focus:outline-none"
            />
          ) : (
            <div className="task-wysiwyg-editor">
              <EditorContent editor={editor} />
            </div>
          )}

          {!sourceMode && editor && (
            <div className="touch-expand-grid grid grid-rows-[0fr] opacity-0 transition-[grid-template-rows,opacity] duration-150 ease-[var(--ease-spring)] group-focus-within/plan:grid-rows-[1fr] group-focus-within/plan:opacity-100 group-hover/plan:grid-rows-[1fr] group-hover/plan:opacity-100">
              <div className="overflow-hidden">
                <div className="mt-2 flex flex-wrap items-center gap-0.5 border-t border-line/45 pt-1.5">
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
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
