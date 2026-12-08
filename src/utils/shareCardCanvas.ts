import { describeDeadline, formatLocalIsoDate } from '@/domain/deadline';
import {
  type ShareFormatOptions,
  type ShareSnapshotPayload,
  stripMarkdownForChat,
} from '@/domain/shareFormat';
import { getChildTasks, isTaskCompleted, type ScheduleTask, type TaskStatus } from '@/domain/task';

const CARD_WIDTH = 720;
const OUTER_PAD = 28;
const INNER_PAD = 28;
const CONTENT_WIDTH = CARD_WIDTH - OUTER_PAD * 2 - INNER_PAD * 2;
const FONT_FAMILY =
  '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Inter", system-ui, sans-serif';

interface WrappedLine {
  text: string;
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): WrappedLine[] {
  const result: WrappedLine[] = [];
  for (const paragraph of text.split('\n')) {
    if (!paragraph.trim()) {
      result.push({ text: '' });
      continue;
    }
    let current = '';
    for (const ch of paragraph) {
      const next = current + ch;
      if (ctx.measureText(next).width > maxWidth && current.length > 0) {
        result.push({ text: current });
        current = ch;
      } else {
        current = next;
      }
    }
    if (current) {
      result.push({ text: current });
    }
  }
  return result;
}

function statusColors(status: TaskStatus): {
  fg: string;
  bg: string;
  labelZh: string;
  labelEn: string;
} {
  switch (status) {
    case 'done':
      return { fg: '#1f7a49', bg: '#eef8f2', labelZh: '已完成', labelEn: 'Done' };
    case 'in_progress':
      return { fg: '#2563eb', bg: '#eef4ff', labelZh: '进行中', labelEn: 'In Progress' };
    case 'blocked':
      return { fg: '#c2410c', bg: '#fff3ed', labelZh: '阻塞', labelEn: 'Blocked' };
    case 'in_review':
      return { fg: '#6d28d9', bg: '#f4f0ff', labelZh: '待验收', labelEn: 'In Review' };
    default:
      return { fg: '#5c6166', bg: '#f4f3ef', labelZh: '待开始', labelEn: 'To Do' };
  }
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

interface LayoutTaskBlock {
  task: ScheduleTask;
  titleLines: WrappedLine[];
  metaText: string;
  detailLines: WrappedLine[];
  children: Array<{
    child: ScheduleTask;
    lines: WrappedLine[];
  }>;
  height: number;
}

export function renderShareCardCanvas(
  snapshot: Pick<ShareSnapshotPayload, 'title' | 'subtitle' | 'tasks' | 'createdAt'>,
  options: ShareFormatOptions = {},
  now: Date = new Date(),
): HTMLCanvasElement {
  const { includeSubtasks = true, includeDetails = true, locale = 'zh-CN' } = options;
  const allTasks = snapshot.tasks;
  const idSet = new Set(allTasks.map((t) => t.id));
  const roots = allTasks.filter((t) => !t.parentId || !idSet.has(t.parentId));
  const doneCount = roots.filter((t) => isTaskCompleted(t)).length;
  const pct = roots.length > 0 ? Math.round((doneCount / roots.length) * 100) : 0;

  // Use offscreen measure canvas first to compute exact dynamic height
  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) {
    return measureCanvas;
  }

  mctx.font = `600 22px ${FONT_FAMILY}`;
  const headerTitleLines = wrapText(mctx, snapshot.title || 'Project Schedule', CONTENT_WIDTH - 90);
  const headerHeight = headerTitleLines.length * 30 + (snapshot.subtitle ? 24 : 0) + 42;

  const blocks: LayoutTaskBlock[] = [];
  let bodyHeight = 0;

  for (const task of roots) {
    mctx.font = `600 15px ${FONT_FAMILY}`;
    const titleLines = wrapText(mctx, task.title, CONTENT_WIDTH - 110);

    const scope = [task.project, task.workItem].filter(Boolean).join(' / ');
    const dl = describeDeadline(task.deadline, now, locale).compactLabel;
    const metaText = [dl, scope].filter(Boolean).join(' · ');

    let detailLines: WrappedLine[] = [];
    if (includeDetails && task.details?.trim()) {
      mctx.font = `400 12.5px ${FONT_FAMILY}`;
      detailLines = wrapText(mctx, stripMarkdownForChat(task.details), CONTENT_WIDTH - 36).slice(
        0,
        6,
      );
    }

    const childBlocks: LayoutTaskBlock['children'] = [];
    if (includeSubtasks) {
      const kids = getChildTasks(allTasks, task.id);
      mctx.font = `400 13px ${FONT_FAMILY}`;
      for (const child of kids) {
        const lines = wrapText(mctx, child.title, CONTENT_WIDTH - 56);
        childBlocks.push({ child, lines });
      }
    }

    let h = 16 + titleLines.length * 22 + 20; // top pad + title + meta
    if (detailLines.length > 0) {
      h += 6 + detailLines.length * 18;
    }
    if (childBlocks.length > 0) {
      h += 8;
      for (const cb of childBlocks) {
        h += cb.lines.length * 19 + 4;
      }
    }
    h += 14;
    blocks.push({ task, titleLines, metaText, detailLines, children: childBlocks, height: h });
    bodyHeight += h + 10;
  }

  if (roots.length === 0) {
    bodyHeight = 64;
  }

  const footerHeight = 44;
  const totalHeight = OUTER_PAD * 2 + INNER_PAD * 2 + headerHeight + bodyHeight + footerHeight;

  const dpr = 2;
  const canvas = document.createElement('canvas');
  canvas.width = CARD_WIDTH * dpr;
  canvas.height = totalHeight * dpr;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.scale(dpr, dpr);

  // Warm paper canvas background
  ctx.fillStyle = '#f8f7f4';
  ctx.fillRect(0, 0, CARD_WIDTH, totalHeight);

  // Main surface card
  const cardX = OUTER_PAD;
  const cardY = OUTER_PAD;
  const cardW = CARD_WIDTH - OUTER_PAD * 2;
  const cardH = totalHeight - OUTER_PAD * 2;

  ctx.save();
  ctx.shadowColor = 'rgba(15, 18, 22, 0.08)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 6;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 16);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.restore();

  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 16);
  ctx.strokeStyle = '#eae8e1';
  ctx.lineWidth = 1;
  ctx.stroke();

  let cursorY = cardY + INNER_PAD;
  const leftX = cardX + INNER_PAD;

  // Header title + completion pill
  ctx.font = `600 22px ${FONT_FAMILY}`;
  ctx.fillStyle = '#1f2326';
  for (const line of headerTitleLines) {
    ctx.fillText(line.text, leftX, cursorY + 20);
    cursorY += 30;
  }

  // Right progress badge
  const pctText = `${pct}% · ${doneCount}/${roots.length}`;
  ctx.font = `600 12px ${FONT_FAMILY}`;
  const pctW = ctx.measureText(pctText).width + 20;
  drawRoundedRect(ctx, cardX + cardW - INNER_PAD - pctW, cardY + INNER_PAD + 2, pctW, 24, 12);
  ctx.fillStyle = pct === 100 && roots.length > 0 ? '#eef8f2' : '#f4f3ef';
  ctx.fill();
  ctx.fillStyle = pct === 100 && roots.length > 0 ? '#1f7a49' : '#1f2326';
  ctx.fillText(pctText, cardX + cardW - INNER_PAD - pctW + 10, cardY + INNER_PAD + 18);

  if (snapshot.subtitle) {
    ctx.font = `400 13px ${FONT_FAMILY}`;
    ctx.fillStyle = '#5c6166';
    ctx.fillText(snapshot.subtitle, leftX, cursorY + 10);
    cursorY += 24;
  }

  // Progress bar
  cursorY += 10;
  const barW = CONTENT_WIDTH;
  const barH = 7;
  drawRoundedRect(ctx, leftX, cursorY, barW, barH, 4);
  ctx.fillStyle = '#eeede8';
  ctx.fill();
  if (roots.length > 0) {
    const doneW = (doneCount / roots.length) * barW;
    if (doneW > 0) {
      drawRoundedRect(ctx, leftX, cursorY, Math.max(doneW, 8), barH, 4);
      ctx.fillStyle = '#1f7a49';
      ctx.fill();
    }
  }
  cursorY += 26;

  // Divider
  ctx.beginPath();
  ctx.moveTo(leftX, cursorY);
  ctx.lineTo(leftX + CONTENT_WIDTH, cursorY);
  ctx.strokeStyle = '#eae8e1';
  ctx.lineWidth = 1;
  ctx.stroke();
  cursorY += 16;

  // Task blocks
  if (blocks.length === 0) {
    ctx.font = `400 14px ${FONT_FAMILY}`;
    ctx.fillStyle = '#8e9399';
    ctx.fillText(
      locale === 'en' ? 'No tasks in this snapshot.' : '当前范围内暂无任务',
      leftX,
      cursorY + 28,
    );
    cursorY += 64;
  } else {
    for (const block of blocks) {
      const bx = leftX;
      const by = cursorY;
      const bw = CONTENT_WIDTH;
      const bh = block.height;

      drawRoundedRect(ctx, bx, by, bw, bh, 10);
      ctx.fillStyle = '#faf9f7';
      ctx.fill();
      ctx.strokeStyle = '#eae8e1';
      ctx.lineWidth = 1;
      ctx.stroke();

      const st = statusColors(block.task.status);
      // Status indicator dot
      ctx.beginPath();
      ctx.arc(bx + 18, by + 24, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = st.fg;
      ctx.fill();

      // Status pill on right
      const stLabel = locale === 'en' ? st.labelEn : st.labelZh;
      ctx.font = `500 11px ${FONT_FAMILY}`;
      const pillW = ctx.measureText(stLabel).width + 16;
      drawRoundedRect(ctx, bx + bw - 14 - pillW, by + 13, pillW, 20, 10);
      ctx.fillStyle = st.bg;
      ctx.fill();
      ctx.fillStyle = st.fg;
      ctx.fillText(stLabel, bx + bw - 14 - pillW + 8, by + 27);

      // Task title
      let ty = by + 29;
      ctx.font = `600 15px ${FONT_FAMILY}`;
      ctx.fillStyle = block.task.status === 'done' ? '#8e9399' : '#1f2326';
      for (const line of block.titleLines) {
        ctx.fillText(line.text, bx + 32, ty);
        ty += 22;
      }

      // Meta line
      ctx.font = `400 12px ${FONT_FAMILY}`;
      ctx.fillStyle = '#8e9399';
      ctx.fillText(block.metaText, bx + 32, ty - 2);
      ty += 16;

      // Details preview
      if (block.detailLines.length > 0) {
        ty += 4;
        ctx.font = `400 12.5px ${FONT_FAMILY}`;
        ctx.fillStyle = '#5c6166';
        for (const dl of block.detailLines) {
          ctx.fillText(dl.text, bx + 32, ty);
          ty += 18;
        }
      }

      // Subtasks
      if (block.children.length > 0) {
        ty += 6;
        for (const { child, lines } of block.children) {
          const cDone = isTaskCompleted(child);
          // Mini checkbox circle
          ctx.beginPath();
          ctx.arc(bx + 38, ty - 4, 3.5, 0, Math.PI * 2);
          ctx.fillStyle = cDone
            ? '#1f7a49'
            : child.status === 'in_progress'
              ? '#2563eb'
              : '#d5d2c9';
          ctx.fill();

          ctx.font = `400 13px ${FONT_FAMILY}`;
          ctx.fillStyle = cDone ? '#8e9399' : '#3a3f44';
          for (const line of lines) {
            ctx.fillText(line.text, bx + 50, ty);
            ty += 19;
          }
          ty += 4;
        }
      }

      cursorY += bh + 10;
    }
  }

  // Footer
  const footerY = cardY + cardH - INNER_PAD + 4;
  ctx.beginPath();
  ctx.moveTo(leftX, footerY - 22);
  ctx.lineTo(leftX + CONTENT_WIDTH, footerY - 22);
  ctx.strokeStyle = '#eae8e1';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.font = `500 11.5px ${FONT_FAMILY}`;
  ctx.fillStyle = '#8e9399';
  ctx.fillText('Project Schedule', leftX, footerY);
  const dateStr = formatLocalIsoDate(now);
  const dateW = ctx.measureText(dateStr).width;
  ctx.fillText(dateStr, leftX + CONTENT_WIDTH - dateW, footerY);

  return canvas;
}

export async function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}

export async function copyShareCardPng(
  snapshot: Pick<ShareSnapshotPayload, 'title' | 'subtitle' | 'tasks' | 'createdAt'>,
  options: ShareFormatOptions = {},
): Promise<boolean> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.clipboard?.write ||
    typeof ClipboardItem === 'undefined'
  ) {
    return false;
  }
  const canvas = renderShareCardCanvas(snapshot, options);
  const blob = await canvasToPngBlob(canvas);
  if (!blob) return false;
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return true;
  } catch {
    return false;
  }
}

export async function downloadShareCardPng(
  snapshot: Pick<ShareSnapshotPayload, 'title' | 'subtitle' | 'tasks' | 'createdAt'>,
  options: ShareFormatOptions = {},
): Promise<boolean> {
  const canvas = renderShareCardCanvas(snapshot, options);
  const blob = await canvasToPngBlob(canvas);
  if (!blob) return false;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  const safeName = (snapshot.title || 'schedule-share').replace(/[\\/:*?"<>|]/g, '-').slice(0, 48);
  anchor.href = url;
  anchor.download = `${safeName}.png`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}
