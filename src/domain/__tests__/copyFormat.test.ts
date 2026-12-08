import { describe, expect, it } from 'vitest';
import {
  allocateUniqueCopyName,
  cloneTasksWithChildren,
  formatMilestoneAsMarkdown,
  formatProjectAsMarkdown,
  formatTaskAsMarkdown,
  formatTasksAsMarkdown,
} from '../copyFormat.ts';
import { buildMilestoneSkillKey, type MilestoneSkillConfig } from '../skill.ts';
import { createScheduleTask } from '../task.ts';

describe('copyFormat domain', () => {
  const now = new Date('2026-12-08T10:00:00.000Z');
  const parent = createScheduleTask(
    {
      title: 'Cold start session restore',
      project: 'jwork',
      workItem: 'M3 Cold Start',
      deadline: '2026-12-30',
      details: 'Persist provider_session_id on boot.',
    },
    now,
    'task-parent-1',
  );
  const child = createScheduleTask(
    {
      title: 'Persist provider_session_id',
      parentId: parent.id,
      project: 'jwork',
      workItem: 'M3 Cold Start',
      deadline: '2026-12-30',
      status: 'in_progress',
    },
    now,
    'task-child-1',
  );
  const standalone = createScheduleTask(
    {
      title: 'Fix typo in README',
      project: 'jwork',
      deadline: '2026-12-20',
    },
    now,
    'task-direct-1',
  );
  const allTasks = [parent, child, standalone];
  const milestoneSkills: MilestoneSkillConfig[] = [
    {
      key: buildMilestoneSkillKey('jwork', 'M3 Cold Start') ?? '',
      project: 'jwork',
      workItem: 'M3 Cold Start',
      skills: [{ name: 'jai-reference' }],
      rules: 'Use SQLite single-writer.',
      updatedAt: '2026-12-08T10:00:00.000Z',
    },
  ];

  it('formats single task, multi-task, milestone, and project as clean Markdown', () => {
    const singleMd = formatTaskAsMarkdown(parent, allTasks, {
      milestoneSkills,
      includeMilestoneSkills: true,
    });
    expect(singleMd).toContain('**Cold start session restore**');
    expect(singleMd).toContain('`jai-reference`');
    expect(singleMd).toContain('Use SQLite single-writer.');
    expect(singleMd).toContain('  - [~] `in_progress` Persist provider_session_id');

    // Selecting both parent and child should not duplicate the child block
    const multiMd = formatTasksAsMarkdown([parent, child, standalone], allTasks, milestoneSkills);
    expect(multiMd.match(/- \[~\] `in_progress` Persist provider_session_id/g)?.length).toBe(1);
    expect(multiMd).toContain('**Fix typo in README**');

    const milestoneMd = formatMilestoneAsMarkdown({
      project: 'jwork',
      workItem: 'M3 Cold Start',
      tasks: [parent],
      allTasks,
      milestoneSkills,
    });
    expect(milestoneMd).toContain('## jwork / M3 Cold Start (0/1)');
    expect(milestoneMd).toContain('> **Skills**: `jai-reference`');

    const projectMd = formatProjectAsMarkdown({
      project: 'jwork',
      tasks: allTasks,
      allTasks,
      milestoneSkills,
      directSectionLabel: 'Direct under project',
    });
    expect(projectMd).toContain('# jwork (0/2)');
    expect(projectMd).toContain('## jwork / M3 Cold Start (0/1)');
    expect(projectMd).toContain('## Direct under project');
  });

  it('clones tasks + child subtasks with fresh remapped parentIds and unique copy names', () => {
    const clones = cloneTasksWithChildren({
      sourceTasks: [parent, child],
      allTasks,
      workItemOverride: 'M3 Cold Start (副本)',
      nowIso: '2026-12-08T12:00:00.000Z',
    });
    expect(clones).toHaveLength(2);
    const clonedParent = clones.find((t) => !t.parentId);
    const clonedChild = clones.find((t) => Boolean(t.parentId));
    expect(clonedParent).toBeDefined();
    expect(clonedChild).toBeDefined();
    expect(clonedParent?.id).not.toBe(parent.id);
    expect(clonedChild?.id).not.toBe(child.id);
    expect(clonedChild?.parentId).toBe(clonedParent?.id);
    expect(clonedParent?.workItem).toBe('M3 Cold Start (副本)');
    expect(clonedChild?.workItem).toBe('M3 Cold Start (副本)');

    expect(allocateUniqueCopyName('jwork', ['jwork'])).toBe('jwork (副本)');
    expect(allocateUniqueCopyName('jwork', ['jwork', 'jwork (副本)'])).toBe('jwork (副本 2)');
  });
});
