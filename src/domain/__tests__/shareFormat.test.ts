import { describe, expect, it } from 'vitest';
import {
  collectShareTaskBundle,
  formatShareCleanMarkdown,
  formatSharePlainText,
  formatSharePlainTitles,
  formatShareTitlesOnly,
  selectTasksByCopyPreset,
  stripMarkdownForChat,
} from '../shareFormat.ts';
import { createScheduleTask, transitionTaskStatus } from '../task.ts';

describe('shareFormat domain', () => {
  const now = new Date('2026-12-08T10:00:00+08:00');

  const doneToday = transitionTaskStatus(
    createScheduleTask(
      {
        title: 'Finish SQLite migration',
        project: 'jwork',
        workItem: 'M2 State',
        deadline: '2026-12-08',
        details: '## Summary\n- Migrated **tasks** table cleanly',
      },
      now,
      't-done-today',
    ),
    'done',
    '2026-12-08T09:30:00+08:00',
  );

  const doneEarlier = transitionTaskStatus(
    createScheduleTask(
      {
        title: 'Old completed task',
        project: 'jwork',
        deadline: '2026-12-01',
      },
      new Date('2026-12-01T10:00:00+08:00'),
      't-done-old',
    ),
    'done',
    '2026-12-01T15:00:00+08:00',
  );

  const activeToday = createScheduleTask(
    {
      title: 'Cold start recovery engine',
      project: 'jwork',
      workItem: 'M3 Cold Start',
      deadline: '2026-12-08',
      status: 'in_progress',
      details: '## Plan\n- Persist `provider_session_id`',
    },
    now,
    't-active-today',
  );

  const childSub = createScheduleTask(
    {
      title: 'Persist provider_session_id',
      parentId: activeToday.id,
      project: 'jwork',
      workItem: 'M3 Cold Start',
      deadline: '2026-12-08',
    },
    now,
    't-child-1',
  );

  const activeFuture = createScheduleTask(
    {
      title: 'Future Q1 polish',
      project: 'jwork',
      deadline: '2026-12-30',
    },
    now,
    't-active-future',
  );

  const all = [doneToday, doneEarlier, activeToday, childSub, activeFuture];

  it('selects today done/active/all and schedule done/active accurately', () => {
    expect(selectTasksByCopyPreset(all, 'today_done', now).map((t) => t.id)).toEqual([
      't-done-today',
    ]);
    expect(selectTasksByCopyPreset(all, 'today_active', now).map((t) => t.id)).toEqual([
      't-active-today',
    ]);
    expect(selectTasksByCopyPreset(all, 'today_all', now).map((t) => t.id)).toEqual([
      't-active-today',
      't-done-today',
    ]);
    expect(selectTasksByCopyPreset(all, 'schedule_done', now).map((t) => t.id)).toEqual([
      't-done-today',
      't-done-old',
    ]);
    expect(selectTasksByCopyPreset(all, 'schedule_active', now).map((t) => t.id)).toEqual([
      't-active-today',
      't-active-future',
    ]);
  });

  it('renders plain text and compact Markdown without raw ## headings', () => {
    expect(stripMarkdownForChat('## Plan\n- Persist `id`')).toBe('▸ Plan\n· Persist id');

    const { bundle } = collectShareTaskBundle([doneToday, activeToday], all);
    const plain = formatSharePlainText(
      { title: 'jwork 今日进展', tasks: bundle },
      { includeSubtasks: true, includeDetails: true, locale: 'zh-CN' },
      now,
    );
    expect(plain).toContain('【jwork 今日进展】（完成 1/2）');
    expect(plain).toContain('✅ Finish SQLite migration');
    expect(plain).toContain('🔄 Cold start recovery engine');
    expect(plain).toContain('◦ Persist provider_session_id');
    expect(plain).not.toContain('##');

    const compactMd = formatShareCleanMarkdown(
      { title: 'jwork 今日进展', tasks: bundle },
      { includeSubtasks: true, includeDetails: true, locale: 'zh-CN' },
      now,
    );
    expect(compactMd).toContain('**jwork 今日进展** (1/2)');
    expect(compactMd).toContain('**Plan**');
    expect(compactMd).not.toMatch(/^##\s/m);

    const titlesOnly = formatShareTitlesOnly({ tasks: bundle });
    expect(titlesOnly).toBe(
      '- [x] Finish SQLite migration\n- [ ] Cold start recovery engine\n  - [ ] Persist provider_session_id',
    );
    const titlesWithoutSubtasks = formatShareTitlesOnly(
      { tasks: bundle },
      { includeSubtasks: false },
    );
    expect(titlesWithoutSubtasks).toBe(
      '- [x] Finish SQLite migration\n- [ ] Cold start recovery engine',
    );
    expect(formatSharePlainTitles({ tasks: bundle }, { includeSubtasks: false })).toBe(
      'Finish SQLite migration\nCold start recovery engine',
    );
    expect(formatSharePlainTitles({ tasks: bundle }, { includeSubtasks: true })).toBe(
      'Finish SQLite migration\nCold start recovery engine\n  Persist provider_session_id',
    );
  });
});
