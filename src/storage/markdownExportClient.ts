import { uploadAttachmentToApi } from '@/api/scheduleApi';
import { formatLocalIsoDate } from '@/domain/deadline';
import { buildMarkdownExportBundle } from '@/domain/markdownSchedule';
import {
  createTaskId,
  type ScheduleTask,
  sanitizeAttachmentFileName,
  type TaskAttachment,
} from '@/domain/task';
import { buildZipArchive, type ZipEntryInput } from '@/domain/zipBuilder';

interface DirectoryHandle {
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<DirectoryHandle>;
  getFileHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<{
    createWritable(): Promise<{
      write(data: Uint8Array | string): Promise<void>;
      close(): Promise<void>;
    }>;
  }>;
}

interface DirectoryPickerWindow extends Window {
  showDirectoryPicker?: (options?: { mode?: 'read' | 'readwrite' }) => Promise<DirectoryHandle>;
}

export function supportsDirectoryExport(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as DirectoryPickerWindow).showDirectoryPicker === 'function'
  );
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

function decodeDataUrlToBytes(dataUrl: string): Uint8Array | null {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    return null;
  }
  const meta = dataUrl.slice(0, commaIdx);
  const body = dataUrl.slice(commaIdx + 1);
  if (meta.includes(';base64')) {
    const binary = atob(body);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  return new TextEncoder().encode(decodeURIComponent(body));
}

export async function resolveAttachmentBytes(
  attachment: TaskAttachment,
): Promise<Uint8Array | null> {
  if (attachment.dataUrl) {
    return decodeDataUrlToBytes(attachment.dataUrl);
  }
  if (attachment.url.startsWith('data:')) {
    return decodeDataUrlToBytes(attachment.url);
  }
  try {
    const res = await fetch(attachment.url);
    if (!res.ok) {
      return null;
    }
    return new Uint8Array(await res.arrayBuffer());
  } catch {
    return null;
  }
}

export async function storeTaskAttachmentFile(
  file: File,
  preferApi: boolean,
): Promise<TaskAttachment> {
  const dataUrl = await readFileAsDataUrl(file);
  const safeName = sanitizeAttachmentFileName(file.name || 'attachment');
  const mimeType = file.type || 'application/octet-stream';

  if (preferApi) {
    const uploaded = await uploadAttachmentToApi({
      name: safeName,
      mimeType,
      dataBase64: dataUrl,
    });
    if (uploaded) {
      return uploaded;
    }
  }

  const id = `att-${createTaskId().slice(0, 12)}`;
  return {
    id,
    name: safeName,
    mimeType,
    size: file.size,
    url: dataUrl,
    dataUrl,
    createdAt: new Date().toISOString(),
  };
}

function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

/**
 * Exports Markdown cleanly:
 * - No attachments -> downloads a plain `.md` file
 * - With attachments -> downloads a `.zip` bundle containing `schedule.md` + `attachments/*`
 */
export async function downloadMarkdownExport(
  tasks: readonly ScheduleTask[],
  now: Date = new Date(),
): Promise<{ kind: 'md' | 'zip'; attachmentCount: number }> {
  const todayIso = formatLocalIsoDate(now);
  const bundle = buildMarkdownExportBundle(tasks, now);

  if (bundle.attachments.length === 0) {
    const blob = new Blob([bundle.markdown], { type: 'text/markdown;charset=utf-8' });
    triggerBrowserDownload(blob, `project-schedule-${todayIso}.md`);
    return { kind: 'md', attachmentCount: 0 };
  }

  const encoder = new TextEncoder();
  const entries: ZipEntryInput[] = [
    { path: `project-schedule-${todayIso}.md`, data: encoder.encode(bundle.markdown) },
  ];

  let copiedCount = 0;
  for (const item of bundle.attachments) {
    const bytes = await resolveAttachmentBytes(item.attachment);
    if (bytes) {
      entries.push({ path: item.exportRelPath, data: bytes });
      copiedCount += 1;
    }
  }

  const zipBytes = buildZipArchive(entries, now);
  const zipBuffer = zipBytes.buffer.slice(
    zipBytes.byteOffset,
    zipBytes.byteOffset + zipBytes.byteLength,
  ) as ArrayBuffer;
  const blob = new Blob([zipBuffer], { type: 'application/zip' });
  triggerBrowserDownload(blob, `project-schedule-${todayIso}.zip`);
  return { kind: 'zip', attachmentCount: copiedCount };
}

/**
 * Exports `project-schedule-YYYY-MM-DD.md` AND copies every attachment into `<chosenDir>/attachments/`.
 */
export async function exportMarkdownToLocalFolder(
  tasks: readonly ScheduleTask[],
  now: Date = new Date(),
): Promise<{ attachmentCount: number; fileName: string } | null> {
  const win = window as DirectoryPickerWindow;
  if (typeof win.showDirectoryPicker !== 'function') {
    return null;
  }

  const rootDir = await win.showDirectoryPicker({ mode: 'readwrite' });
  const todayIso = formatLocalIsoDate(now);
  const fileName = `project-schedule-${todayIso}.md`;
  const bundle = buildMarkdownExportBundle(tasks, now);

  const mdHandle = await rootDir.getFileHandle(fileName, { create: true });
  const mdWriter = await mdHandle.createWritable();
  await mdWriter.write(bundle.markdown);
  await mdWriter.close();

  let copiedCount = 0;
  if (bundle.attachments.length > 0) {
    const attDir = await rootDir.getDirectoryHandle('attachments', { create: true });
    for (const item of bundle.attachments) {
      const bytes = await resolveAttachmentBytes(item.attachment);
      if (!bytes) {
        continue;
      }
      const fileHandle = await attDir.getFileHandle(item.fileName, { create: true });
      const writer = await fileHandle.createWritable();
      await writer.write(bytes);
      await writer.close();
      copiedCount += 1;
    }
  }

  return { attachmentCount: copiedCount, fileName };
}
