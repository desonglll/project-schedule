import { describe, expect, it } from 'vitest';
import {
  buildMilestoneSkillKey,
  type MilestoneSkillConfig,
  normalizeSkillRef,
  resolveEffectiveSkills,
} from '../skill.ts';

describe('skill domain', () => {
  it('parses compact CLI skill syntax name::path::note', () => {
    expect(normalizeSkillRef('jai-reference')).toEqual({ name: 'jai-reference' });
    expect(
      normalizeSkillRef(
        'jai-reference::~/.agents/skills/jai-reference/SKILL.md::Use for .jai files',
      ),
    ).toEqual({
      name: 'jai-reference',
      path: '~/.agents/skills/jai-reference/SKILL.md',
      note: 'Use for .jai files',
    });
  });

  it('merges milestone, parent, and task skills in inherit mode and respects override mode', () => {
    const milestoneSkills: MilestoneSkillConfig[] = [
      {
        key: buildMilestoneSkillKey('jwork', 'M3 Cold Start') ?? '',
        project: 'jwork',
        workItem: 'M3 Cold Start',
        skills: [
          { name: 'jai-reference', path: '~/.agents/skills/jai-reference/SKILL.md' },
          { name: 'mikeshinoda-way' },
        ],
        rules: 'Always persist via single-writer SQLite.',
        updatedAt: '2026-12-08T10:00:00.000Z',
      },
    ];

    const parent = {
      project: 'jwork',
      workItem: 'M3 Cold Start',
      skills: [{ name: 'maintainable-code-size' }],
      skillRules: 'Keep modules under 400 lines.',
    };

    const childInherit = resolveEffectiveSkills({
      task: {
        project: 'jwork',
        workItem: 'M3 Cold Start',
        skills: [{ name: 'mikeshinoda-way', note: 'Extra verify step' }],
        skillRules: 'Run cold-start integration test.',
      },
      parentTask: parent,
      milestoneSkills,
    });

    expect(childInherit.mode).toBe('inherit');
    expect(childInherit.skills.map((s) => `${s.name}:${s.source}`)).toEqual([
      'jai-reference:milestone',
      'mikeshinoda-way:task',
      'maintainable-code-size:parent',
    ]);
    expect(childInherit.skills.find((s) => s.name === 'mikeshinoda-way')?.note).toBe(
      'Extra verify step',
    );
    expect(childInherit.rules).toContain('Always persist via single-writer SQLite.');
    expect(childInherit.rules).toContain('Keep modules under 400 lines.');
    expect(childInherit.rules).toContain('Run cold-start integration test.');

    const taskOverride = resolveEffectiveSkills({
      task: {
        project: 'jwork',
        workItem: 'M3 Cold Start',
        skillMode: 'override',
        skills: [{ name: 'custom-only' }],
        skillRules: 'Override rules only.',
      },
      milestoneSkills,
    });

    expect(taskOverride.mode).toBe('override');
    expect(taskOverride.skills).toEqual([{ name: 'custom-only', source: 'task' }]);
    expect(taskOverride.rules).toBe('Override rules only.');
    expect(taskOverride.milestoneRules).toBeUndefined();
  });
});
