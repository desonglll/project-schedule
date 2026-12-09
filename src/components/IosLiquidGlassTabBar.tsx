import { CalendarClock, Kanban, Layers, Plus } from 'lucide-react';
import { useI18n } from '@/i18n/useI18n';
import { triggerHaptic } from '@/native/capacitor';
import type { TaskViewMode } from '@/store/useProjectStore';

interface IosLiquidGlassTabBarProps {
  viewMode: TaskViewMode;
  onViewModeChange: (mode: TaskViewMode) => void;
  onQuickAdd: () => void;
}

/**
 * iOS 26 Liquid Glass floating bottom tab capsule + detached circular `+` compose button.
 * Keeps primary navigation comfortably reachable in the thumb zone while letting list content
 * glide translucently beneath frosted glass.
 */
export function IosLiquidGlassTabBar({
  viewMode,
  onViewModeChange,
  onQuickAdd,
}: IosLiquidGlassTabBarProps) {
  const { t } = useI18n();

  const tabs: Array<{ id: TaskViewMode; label: string; icon: typeof CalendarClock }> = [
    { id: 'schedule', label: t.workItems.viewSchedule, icon: CalendarClock },
    { id: 'grouped', label: t.workItems.viewGrouped, icon: Layers },
    { id: 'board', label: t.workItems.viewBoard, icon: Kanban },
  ];

  return (
    <nav
      aria-label={t.workItems.viewToggleAria}
      data-no-marquee="true"
      className="pointer-events-none fixed inset-x-4 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-30 flex items-center justify-between gap-2.5"
    >
      <div className="ios-liquid-glass pointer-events-auto grid h-[54px] flex-1 grid-cols-3 items-center rounded-full p-1">
        {tabs.map((item) => {
          const Icon = item.icon;
          const active = viewMode === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => {
                if (!active) {
                  triggerHaptic('selection');
                  onViewModeChange(item.id);
                }
              }}
              className={`flex h-full min-w-0 flex-col items-center justify-center gap-0.5 rounded-full px-2 transition-all duration-200 active:scale-[0.95] ${
                active
                  ? 'ios-liquid-pill-active font-semibold text-ink-primary'
                  : 'text-ink-muted hover:text-ink-secondary'
              }`}
            >
              <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={active ? 2.1 : 1.75} />
              <span className="max-w-full truncate text-[10.5px] leading-none">{item.label}</span>
            </button>
          );
        })}
      </div>

      <button
        type="button"
        onClick={() => {
          triggerHaptic('light');
          onQuickAdd();
        }}
        aria-label={t.composer.add}
        title={t.composer.add}
        className="ios-liquid-glass pointer-events-auto inline-flex h-[54px] w-[54px] shrink-0 items-center justify-center rounded-full text-ink-primary transition-transform duration-150 active:scale-[0.9]"
      >
        <Plus className="h-6 w-6" strokeWidth={2.2} />
      </button>
    </nav>
  );
}
