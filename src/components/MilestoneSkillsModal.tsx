import { Plus, Sparkles, Trash2, X } from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { normalizeSkillRef, type SkillRef } from '@/domain/skill';
import { useI18n } from '@/i18n/useI18n';
import { useMilestoneSkillStore } from '@/store/useMilestoneSkillStore';
import { useTaskStore } from '@/store/useTaskStore';

interface MilestoneSkillsModalProps {
  project?: string;
  workItem: string;
  onClose: () => void;
}

export function MilestoneSkillsModal({ project, workItem, onClose }: MilestoneSkillsModalProps) {
  const { t } = useI18n();
  const syncMode = useTaskStore((state) => state.syncMode);
  const showNotice = useTaskStore((state) => state.showNotice);
  const existing = useMilestoneSkillStore((state) => state.getForScope(project, workItem));
  const saveMilestoneSkill = useMilestoneSkillStore((state) => state.saveMilestoneSkill);
  const deleteMilestoneSkill = useMilestoneSkillStore((state) => state.deleteMilestoneSkill);

  const [skills, setSkills] = useState<SkillRef[]>(() => existing?.skills ?? []);
  const [rules, setRules] = useState(() => existing?.rules ?? '');
  const [nameDraft, setNameDraft] = useState('');
  const [pathDraft, setPathDraft] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [showAdvancedAdd, setShowAdvancedAdd] = useState(false);
  const [saving, setSaving] = useState(false);

  const nameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    nameInputRef.current?.focus();
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const appendDraftSkill = () => {
    const trimmedName = nameDraft.trim();
    if (!trimmedName) return;
    const candidate =
      pathDraft.trim() || noteDraft.trim()
        ? normalizeSkillRef({
            name: trimmedName,
            path: pathDraft.trim() || undefined,
            note: noteDraft.trim() || undefined,
          })
        : normalizeSkillRef(trimmedName);
    if (!candidate) return;

    setSkills((prev) => {
      const lower = candidate.name.toLowerCase();
      const idx = prev.findIndex((item) => item.name.toLowerCase() === lower);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = candidate;
        return next;
      }
      return [...prev, candidate];
    });
    setNameDraft('');
    setPathDraft('');
    setNoteDraft('');
    nameInputRef.current?.focus();
  };

  const handleAddForm = (event: FormEvent) => {
    event.preventDefault();
    appendDraftSkill();
  };

  const handleRemoveSkill = (name: string) => {
    const lower = name.toLowerCase();
    setSkills((prev) => prev.filter((item) => item.name.toLowerCase() !== lower));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      // Include any pending typed skill name so users don't lose input when clicking Save directly
      let finalSkills = skills;
      if (nameDraft.trim()) {
        const pending =
          pathDraft.trim() || noteDraft.trim()
            ? normalizeSkillRef({
                name: nameDraft.trim(),
                path: pathDraft.trim() || undefined,
                note: noteDraft.trim() || undefined,
              })
            : normalizeSkillRef(nameDraft.trim());
        if (pending) {
          const lower = pending.name.toLowerCase();
          finalSkills = [...skills.filter((s) => s.name.toLowerCase() !== lower), pending];
        }
      }
      await saveMilestoneSkill(
        {
          project: project ?? null,
          workItem,
          skills: finalSkills,
          rules: rules.trim() || null,
        },
        syncMode === 'api',
      );
      showNotice(
        finalSkills.length > 0 || rules.trim() ? t.skills.savedToast : t.skills.clearedToast,
        'success',
      );
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleClear = async () => {
    setSaving(true);
    try {
      await deleteMilestoneSkill(project ?? null, workItem, syncMode === 'api');
      showNotice(t.skills.clearedToast, 'default');
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const hasContent = skills.length > 0 || Boolean(rules.trim()) || Boolean(existing);

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4">
      <button
        type="button"
        aria-label={t.skills.cancel}
        onClick={onClose}
        className="animate-scrim-enter fixed inset-0 bg-black/45 backdrop-blur-[2px]"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t.skills.modalTitle(workItem)}
        className="animate-sheet-enter surface-floating relative z-10 flex max-h-[92dvh] w-full max-w-[520px] flex-col overflow-hidden rounded-[var(--radius-card)] border border-line shadow-[var(--shadow-floating)] sm:max-h-[85vh]"
      >
        <header className="flex items-start justify-between gap-3 border-b border-line/80 px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 shrink-0 text-accent" />
              <h2 className="truncate text-[15px] font-semibold text-ink-primary">
                {t.skills.modalTitle(workItem)}
              </h2>
              {project && (
                <span className="shrink-0 rounded-full border border-line bg-surface-subtle px-2 py-0.5 text-[11px] font-medium text-ink-secondary">
                  {project}
                </span>
              )}
            </div>
            <p className="text-[12px] leading-relaxed text-ink-muted">{t.skills.modalSubtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.skills.cancel}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-control)] text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-3.5 sm:px-5 sm:py-4">
          {/* Bound skills list + quick add */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-semibold text-ink-secondary">
                {t.skills.boundSkillsLabel}
              </span>
              <button
                type="button"
                onClick={() => setShowAdvancedAdd((prev) => !prev)}
                className="text-[11px] text-ink-muted transition-colors hover:text-ink-primary"
              >
                {showAdvancedAdd ? '−' : '+ path / note'}
              </button>
            </div>

            {skills.length > 0 ? (
              <ul className="space-y-1.5">
                {skills.map((item) => (
                  <li
                    key={item.name}
                    className="flex items-start justify-between gap-2 rounded-[var(--radius-control)] border border-line bg-surface-subtle/60 px-3 py-2"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-1.5">
                        <Sparkles className="h-3 w-3 shrink-0 text-accent/80" />
                        <span className="truncate font-mono text-[12px] font-medium text-ink-primary">
                          {item.name}
                        </span>
                      </div>
                      {item.path && (
                        <div className="truncate font-mono text-[11px] text-ink-muted">
                          {item.path}
                        </div>
                      )}
                      {item.note && (
                        <div className="text-[11px] text-ink-secondary">{item.note}</div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveSkill(item.name)}
                      aria-label={t.skills.removeSkillAria(item.name)}
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--radius-control)] text-ink-muted transition-colors hover:bg-overdue-bg hover:text-overdue-fg"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-[var(--radius-control)] border border-dashed border-line px-3 py-2.5 text-[12px] text-ink-muted">
                {t.skills.emptySkillsHint}
              </p>
            )}

            <form onSubmit={handleAddForm} className="space-y-2">
              <div className="flex items-center gap-1.5">
                <input
                  ref={nameInputRef}
                  type="text"
                  value={nameDraft}
                  onChange={(event) => setNameDraft(event.target.value)}
                  placeholder={t.skills.skillNamePlaceholder}
                  className="h-8 min-w-0 flex-1 rounded-[var(--radius-control)] border border-line bg-surface px-2.5 font-mono text-[12px] text-ink-primary placeholder:font-sans placeholder:text-ink-muted/75 focus:border-line-strong focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!nameDraft.trim()}
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-[var(--radius-control)] border border-line bg-surface-subtle px-3 text-[12px] font-medium text-ink-primary transition-colors hover:border-line-strong hover:bg-surface-hover disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{t.skills.addSkillButton}</span>
                </button>
              </div>
              {showAdvancedAdd && (
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  <input
                    type="text"
                    value={pathDraft}
                    onChange={(event) => setPathDraft(event.target.value)}
                    placeholder={t.skills.skillPathPlaceholder}
                    className="h-7.5 rounded-[var(--radius-control)] border border-line bg-surface px-2.5 font-mono text-[11px] text-ink-primary placeholder:font-sans placeholder:text-ink-muted/75 focus:border-line-strong focus:outline-none"
                  />
                  <input
                    type="text"
                    value={noteDraft}
                    onChange={(event) => setNoteDraft(event.target.value)}
                    placeholder={t.skills.skillNotePlaceholder}
                    className="h-7.5 rounded-[var(--radius-control)] border border-line bg-surface px-2.5 text-[11px] text-ink-primary placeholder:text-ink-muted/75 focus:border-line-strong focus:outline-none"
                  />
                </div>
              )}
            </form>
          </div>

          {/* Inline execution rules */}
          <div className="space-y-1.5 border-t border-line/70 pt-3.5">
            <label
              htmlFor="milestone-skill-rules"
              className="block text-[12px] font-semibold text-ink-secondary"
            >
              {t.skills.rulesLabel}
            </label>
            <textarea
              id="milestone-skill-rules"
              value={rules}
              onChange={(event) => setRules(event.target.value)}
              placeholder={t.skills.rulesPlaceholder}
              rows={4}
              className="w-full resize-y rounded-[var(--radius-control)] border border-line bg-surface px-3 py-2 text-[12px] leading-relaxed text-ink-primary placeholder:text-ink-muted/75 focus:border-line-strong focus:outline-none"
            />
          </div>
        </div>

        <footer className="flex items-center justify-between gap-2 border-t border-line/80 bg-surface-subtle/40 px-5 py-3">
          {hasContent ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleClear()}
              className="inline-flex h-8 items-center gap-1 rounded-[var(--radius-control)] px-2.5 text-[12px] text-overdue-fg transition-colors hover:bg-overdue-bg disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{t.skills.clearAll}</span>
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 items-center rounded-[var(--radius-control)] border border-line bg-surface px-3 text-[12px] font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink-primary"
            >
              {t.skills.cancel}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="inline-flex h-8 items-center rounded-[var(--radius-control)] bg-accent px-3.5 text-[12px] font-medium text-accent-fg transition-colors hover:bg-accent-hover disabled:opacity-45"
            >
              {t.skills.save}
            </button>
          </div>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
