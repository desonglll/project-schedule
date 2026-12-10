import { ChevronRight, Plus, Sparkles, X } from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import {
  normalizeSkillRef,
  resolveEffectiveSkills,
  type SkillRef,
  type TaskSkillMode,
} from '@/domain/skill';
import type { ScheduleTask, UpdateTaskPatch } from '@/domain/task';
import { useI18n } from '@/i18n/useI18n';
import { useMilestoneSkillStore } from '@/store/useMilestoneSkillStore';
import { useTaskStore } from '@/store/useTaskStore';
import { MilestoneSkillsModal } from './MilestoneSkillsModal';

interface TaskSkillsSectionProps {
  task: ScheduleTask;
  onUpdateTask: (taskId: string, patch: UpdateTaskPatch) => void;
}

export function TaskSkillsSection({ task, onUpdateTask }: TaskSkillsSectionProps) {
  const { t } = useI18n();
  const milestoneSkills = useMilestoneSkillStore((state) => state.items);
  const allTasks = useTaskStore((state) => state.tasks);
  const parentTask = task.parentId ? allTasks.find((item) => item.id === task.parentId) : undefined;

  const resolved = resolveEffectiveSkills({
    task,
    parentTask,
    milestoneSkills,
  });

  const hasAny =
    resolved.skills.length > 0 ||
    Boolean(resolved.rules) ||
    Boolean(task.skills?.length) ||
    Boolean(task.skillRules) ||
    task.skillMode === 'override';

  const [open, setOpen] = useState(false);
  const [skillDraft, setSkillDraft] = useState('');
  const [rulesDraft, setRulesDraft] = useState(task.skillRules ?? '');
  const [milestoneModalOpen, setMilestoneModalOpen] = useState(false);
  const latestRulesRef = useRef({
    taskId: task.id,
    saved: task.skillRules ?? '',
    draft: rulesDraft,
    onUpdateTask,
  });
  latestRulesRef.current = {
    taskId: task.id,
    saved: task.skillRules ?? '',
    draft: rulesDraft,
    onUpdateTask,
  };

  useEffect(() => {
    setRulesDraft(task.skillRules ?? '');
  }, [task.skillRules]);

  useEffect(() => {
    return () => {
      const { taskId, saved, draft, onUpdateTask: update } = latestRulesRef.current;
      const trimmed = draft.trim();
      if (trimmed !== saved.trim()) {
        update(taskId, { skillRules: trimmed || null });
      }
    };
  }, []);

  const effectiveMode: TaskSkillMode = task.skillMode === 'override' ? 'override' : 'inherit';
  const taskSkills = task.skills ?? [];

  const handleAddTaskSkill = (event: FormEvent) => {
    event.preventDefault();
    const normalized = normalizeSkillRef(skillDraft);
    if (!normalized) return;
    const lower = normalized.name.toLowerCase();
    const next: SkillRef[] = [
      ...taskSkills.filter((item) => item.name.toLowerCase() !== lower),
      normalized,
    ];
    onUpdateTask(task.id, { skills: next });
    setSkillDraft('');
  };

  const handleRemoveTaskSkill = (name: string) => {
    const lower = name.toLowerCase();
    const next = taskSkills.filter((item) => item.name.toLowerCase() !== lower);
    onUpdateTask(task.id, { skills: next.length > 0 ? next : null });
  };

  const handleModeChange = (nextMode: TaskSkillMode) => {
    onUpdateTask(task.id, { skillMode: nextMode === 'override' ? 'override' : null });
  };

  const commitRules = () => {
    const trimmed = rulesDraft.trim();
    if (trimmed !== (task.skillRules ?? '').trim()) {
      onUpdateTask(task.id, { skillRules: trimmed || null });
    }
  };

  return (
    <div className="rounded-[var(--radius-control)] border border-line/70 bg-surface-subtle/35 px-2.5 py-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-[12px] text-ink-secondary transition-colors hover:text-ink-primary"
        >
          <ChevronRight
            className={`h-3.5 w-3.5 shrink-0 text-ink-muted transition-transform duration-150 ${
              open ? 'rotate-90' : ''
            }`}
          />
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-accent/80" />
          <span className="font-medium">{t.skills.taskSectionTitle}</span>
          {hasAny ? (
            <span className="flex flex-wrap items-center gap-1">
              {resolved.skills.slice(0, 3).map((item) => (
                <span
                  key={`${item.source}-${item.name}`}
                  className={`rounded-full px-1.5 py-px font-mono text-[10px] ${
                    item.source === 'task'
                      ? 'border border-accent/35 bg-surface text-ink-primary'
                      : 'border border-line bg-surface/75 text-ink-secondary'
                  }`}
                >
                  {item.name}
                </span>
              ))}
              {resolved.skills.length > 3 && (
                <span className="text-[10px] text-ink-muted">+{resolved.skills.length - 3}</span>
              )}
              {resolved.rules && resolved.skills.length === 0 && (
                <span className="rounded-full border border-line bg-surface/75 px-1.5 py-px text-[10px] text-ink-secondary">
                  rules
                </span>
              )}
            </span>
          ) : (
            <span className="text-[11px] text-ink-muted">{t.skills.noSkillsConfigured}</span>
          )}
        </button>

        {task.workItem && (
          <button
            type="button"
            onClick={() => setMilestoneModalOpen(true)}
            className="shrink-0 text-[11px] font-medium text-ink-muted transition-colors hover:text-ink-primary"
          >
            {t.skills.editMilestoneSkills}
          </button>
        )}
      </div>

      {open && (
        <div className="mt-2.5 space-y-2.5 border-t border-line/65 pt-2.5">
          {/* Mode selector + inherited preview */}
          {task.workItem && (
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-ink-muted">
                  {t.skills.inheritedFromMilestone(task.workItem)}
                </span>
                <div className="inline-flex rounded-[var(--radius-control)] border border-line bg-surface p-0.5 text-[11px]">
                  <button
                    type="button"
                    aria-pressed={effectiveMode === 'inherit'}
                    onClick={() => handleModeChange('inherit')}
                    className={`rounded-[calc(var(--radius-control)-2px)] px-2 py-0.5 font-medium transition-colors ${
                      effectiveMode === 'inherit'
                        ? 'bg-ink-primary text-canvas'
                        : 'text-ink-muted hover:text-ink-primary'
                    }`}
                  >
                    {t.skills.modeInherit}
                  </button>
                  <button
                    type="button"
                    aria-pressed={effectiveMode === 'override'}
                    onClick={() => handleModeChange('override')}
                    className={`rounded-[calc(var(--radius-control)-2px)] px-2 py-0.5 font-medium transition-colors ${
                      effectiveMode === 'override'
                        ? 'bg-ink-primary text-canvas'
                        : 'text-ink-muted hover:text-ink-primary'
                    }`}
                  >
                    {t.skills.modeOverride}
                  </button>
                </div>
              </div>

              {effectiveMode === 'inherit' &&
                (resolved.skills.some((s) => s.source !== 'task') || resolved.milestoneRules) && (
                  <div className="space-y-1 rounded-[var(--radius-control)] bg-surface/75 px-2.5 py-2 text-[11px] text-ink-secondary">
                    {resolved.skills.filter((s) => s.source !== 'task').length > 0 && (
                      <div className="flex flex-wrap items-center gap-1">
                        {resolved.skills
                          .filter((s) => s.source !== 'task')
                          .map((s) => (
                            <span
                              key={`${s.source}-${s.name}`}
                              title={s.path ?? s.note}
                              className="inline-flex items-center gap-1 rounded-full border border-line bg-surface-subtle px-2 py-0.5 font-mono text-[10px] text-ink-secondary"
                            >
                              <Sparkles className="h-2.5 w-2.5 text-ink-muted" />
                              {s.name}
                            </span>
                          ))}
                      </div>
                    )}
                    {resolved.milestoneRules && (
                      <p className="whitespace-pre-wrap text-[11px] leading-relaxed text-ink-muted">
                        {resolved.milestoneRules}
                      </p>
                    )}
                  </div>
                )}
            </div>
          )}

          {/* Task-level skills */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-ink-secondary">
              {t.skills.taskExtraSkillsLabel}
            </div>
            {taskSkills.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {taskSkills.map((item) => (
                  <span
                    key={item.name}
                    title={item.path ?? item.note}
                    className="inline-flex items-center gap-1 rounded-full border border-line-strong bg-surface px-2 py-0.5 font-mono text-[11px] text-ink-primary"
                  >
                    <span>{item.name}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveTaskSkill(item.name)}
                      aria-label={t.skills.removeSkillAria(item.name)}
                      className="text-ink-muted transition-colors hover:text-overdue-fg"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <form onSubmit={handleAddTaskSkill} className="flex items-center gap-1.5">
              <input
                type="text"
                value={skillDraft}
                onChange={(event) => setSkillDraft(event.target.value)}
                placeholder={t.skills.skillNamePlaceholder}
                className="h-7 min-w-0 flex-1 rounded-[var(--radius-control)] border border-line bg-surface px-2 font-mono text-[11px] text-ink-primary placeholder:font-sans placeholder:text-ink-muted/75 focus:border-line-strong focus:outline-none"
              />
              <button
                type="submit"
                disabled={!skillDraft.trim()}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-[var(--radius-control)] border border-line bg-surface px-2.5 text-[11px] font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink-primary disabled:opacity-40"
              >
                <Plus className="h-3 w-3" />
                <span>{t.skills.addSkillButton}</span>
              </button>
            </form>
          </div>

          {/* Task-level inline rules */}
          <textarea
            value={rulesDraft}
            onChange={(event) => setRulesDraft(event.target.value)}
            onBlur={commitRules}
            placeholder={t.skills.taskRulesPlaceholder}
            rows={2}
            className="w-full resize-y rounded-[var(--radius-control)] border border-line bg-surface px-2.5 py-1.5 text-[11px] leading-relaxed text-ink-primary placeholder:text-ink-muted/75 focus:border-line-strong focus:outline-none"
          />
        </div>
      )}

      {milestoneModalOpen && task.workItem && (
        <MilestoneSkillsModal
          project={task.project}
          workItem={task.workItem}
          onClose={() => setMilestoneModalOpen(false)}
        />
      )}
    </div>
  );
}
