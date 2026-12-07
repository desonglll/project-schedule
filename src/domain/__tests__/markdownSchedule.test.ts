import { describe, expect, it } from 'vitest';
import { buildMarkdownExportBundle, parseScheduleFromMarkdown } from '../markdownSchedule.ts';
import { markdownToEditorHtml } from '../richMarkdown.ts';
import { createScheduleTask } from '../task.ts';
import { buildZipArchive } from '../zipBuilder.ts';

describe('markdownSchedule export & paste-import', () => {
  it('exports grouped Markdown with rewritten relative attachment links', () => {
    const now = new Date('2026-12-07T10:00:00+08:00');
    const att = {
      id: 'att-1',
      name: 'arch diagram.png',
      mimeType: 'image/png',
      size: 1024,
      url: '/api/v1/attachments/att-1-arch-diagram.png',
      storageFileName: 'att-1-arch-diagram.png',
      createdAt: '2026-12-07T02:00:00.000Z',
    };
    const docAtt = {
      id: 'att-2',
      name: 'spec.pdf',
      mimeType: 'application/pdf',
      size: 2048,
      url: '/api/v1/attachments/att-2-spec.pdf',
      storageFileName: 'att-2-spec.pdf',
      createdAt: '2026-12-07T02:00:00.000Z',
    };

    const task = createScheduleTask(
      {
        title: 'Finish architecture review',
        deadline: '2026-12-10',
        status: 'in_progress',
        jumpToFront: true,
        details: 'Key notes:\n![arch](/api/v1/attachments/att-1-arch-diagram.png)',
        attachments: [att, docAtt],
      },
      now,
      'task-md-1',
    );

    const bundle = buildMarkdownExportBundle([task], now);
    expect(bundle.attachments).toHaveLength(2);
    expect(bundle.attachments[0]?.exportRelPath).toBe('attachments/arch-diagram.png');
    expect(bundle.attachments[1]?.exportRelPath).toBe('attachments/spec.pdf');
    expect(bundle.markdown).toContain('## Priority Queue');
    expect(bundle.markdown).toContain(
      '`#1` `in_progress` **Finish architecture review** `@2026-12-10`',
    );
    expect(bundle.markdown).toContain('![arch](./attachments/arch-diagram.png)');
    expect(bundle.markdown).toContain('[spec.pdf](./attachments/spec.pdf)');
  });

  it('parses pasted Markdown checklists, queue ranks, deadlines, and indented details', () => {
    const now = new Date('2026-12-07T10:00:00+08:00');
    const pasted = [
      '## Priority Queue',
      '- [~] `#1` `in_progress` **Ship v1.2 release** `@2026-12-10 18:00`',
      '  - [x] Verify changelog',
      '  - [ ] Attach screenshots',
      '  Release notes body text',
      '## Scheduled',
      '- [ ] Review PR feedback @2026-12-12',
      '- Plain bullet item without date',
      '- [x] Fix picker overflow (due: 2026-12-06)',
    ].join('\n');

    const tasks = parseScheduleFromMarkdown(pasted, now);
    expect(tasks).toHaveLength(4);

    expect(tasks[0]?.title).toBe('Ship v1.2 release');
    expect(tasks[0]?.status).toBe('in_progress');
    expect(tasks[0]?.queueOrder).toBe(0);
    expect(tasks[0]?.deadline).toContain('2026-12-10T18:00');
    expect(tasks[0]?.subtasks).toHaveLength(2);
    expect(tasks[0]?.subtasks?.[0]?.completed).toBe(true);
    expect(tasks[0]?.subtasks?.[1]?.title).toBe('Attach screenshots');
    expect(tasks[0]?.details).toBe('Release notes body text');

    expect(tasks[1]?.title).toBe('Review PR feedback');
    expect(tasks[1]?.deadline).toBe('2026-12-12');
    expect(tasks[1]?.queueOrder).toBeNull();

    expect(tasks[2]?.title).toBe('Plain bullet item without date');
    expect(tasks[2]?.deadline).toBe('2026-12-07');

    expect(tasks[3]?.title).toBe('Fix picker overflow');
    expect(tasks[3]?.status).toBe('done');
    expect(tasks[3]?.completedAt).not.toBeNull();
  });

  it('converts Markdown checklists, headings, inline styles, and images to editor HTML', () => {
    const html = markdownToEditorHtml(
      '## Notes\n\n**Bold** and `code`\n\n- [x] Done subitem\n- [ ] Todo subitem\n\n![shot](/api/v1/attachments/a.png)',
    );
    expect(html).toContain('<h2>Notes</h2>');
    expect(html).toContain('<strong>Bold</strong>');
    expect(html).toContain('<code>code</code>');
    expect(html).toContain('data-type="taskList"');
    expect(html).toContain('data-checked="true"');
    expect(html).toContain('<img src="/api/v1/attachments/a.png" alt="shot" />');
  });

  it('builds a valid PKZIP archive header for Markdown + attachment bundles', () => {
    const encoder = new TextEncoder();
    const zip = buildZipArchive([
      { path: 'schedule.md', data: encoder.encode('# Schedule\n') },
      { path: 'attachments/note.txt', data: encoder.encode('hello') },
    ]);
    // Local file header magic PK\x03\x04
    expect(zip[0]).toBe(0x50);
    expect(zip[1]).toBe(0x4b);
    expect(zip[2]).toBe(0x03);
    expect(zip[3]).toBe(0x04);
    // EOCD magic PK\x05\x06 at the end (22 bytes)
    const eocdOffset = zip.length - 22;
    expect(zip[eocdOffset]).toBe(0x50);
    expect(zip[eocdOffset + 1]).toBe(0x4b);
    expect(zip[eocdOffset + 2]).toBe(0x05);
    expect(zip[eocdOffset + 3]).toBe(0x06);
  });
});
