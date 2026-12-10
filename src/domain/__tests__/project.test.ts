import { describe, expect, it } from 'vitest';
import { compareNaturalNames, summarizeProjects } from '../project.ts';
import { createScheduleTask } from '../task.ts';

describe('compareNaturalNames', () => {
  it('orders numeric milestones naturally so M9 precedes M10', () => {
    const names = ['M10 发布', 'M2 核心引擎', 'M1 初始化', 'M9 联调', 'M11 复盘'];
    expect([...names].sort(compareNaturalNames)).toEqual([
      'M1 初始化',
      'M2 核心引擎',
      'M9 联调',
      'M10 发布',
      'M11 复盘',
    ]);
  });

  it('orders dotted versions and Chinese numbered milestones naturally', () => {
    expect(['v1.10', 'v1.2', 'v1.9'].sort(compareNaturalNames)).toEqual(['v1.2', 'v1.9', 'v1.10']);
    expect(['第10期', '第2期', '第9期'].sort(compareNaturalNames)).toEqual([
      '第2期',
      '第9期',
      '第10期',
    ]);
  });

  it('merges project summaries case-insensitively', () => {
    const t1 = createScheduleTask({ title: 'A', project: 'Alpha' }, '2026-12-08T01:00:00Z', '1');
    const t2 = createScheduleTask({ title: 'B', project: 'alpha' }, '2026-12-08T01:00:00Z', '2');
    const summaries = summarizeProjects([t1, t2]);
    expect(summaries).toHaveLength(1);
    expect(summaries[0]).toMatchObject({ name: 'Alpha', total: 2, active: 2, done: 0 });
  });
});
