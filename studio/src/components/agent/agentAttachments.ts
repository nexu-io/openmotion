import {
  buildProjectUploadTargetPath,
  isCloudDirectUploadFile,
  uploadCloudProjectFile,
} from '../../hooks/cloudProjectUpload';
import { getCachedCloudDisklessMode } from '../../utils/cloudRuntime';
import { studioApiFetch } from '../../utils/studioApiFetch';

export const MAX_AGENT_ATTACHMENTS = 8;
export const AGENT_ATTACHMENT_ACCEPT =
  'image/*,video/*,audio/*,.svg,.pdf,.txt,.md,.json,.csv,.woff,.woff2,.ttf,.otf';

export interface PendingAgentAttachment {
  readonly id: string;
  readonly file: File;
  readonly previewUrl: string | null;
  readonly kind: 'image' | 'video' | 'audio' | 'file';
}

export function classifyAttachmentPath(filePath: string): PendingAgentAttachment['kind'] {
  if (/\.(?:png|jpe?g|webp|gif|svg|avif)$/i.test(filePath)) return 'image';
  if (/\.(?:mp4|webm|mov|m4v|mkv|avi)$/i.test(filePath)) return 'video';
  if (/\.(?:mp3|wav|m4a|ogg|aac|flac)$/i.test(filePath)) return 'audio';
  return 'file';
}

export function classifyAgentAttachment(file: File): PendingAgentAttachment['kind'] {
  if (file.type.startsWith('image/')) return 'image';
  if (file.type.startsWith('video/')) return 'video';
  if (file.type.startsWith('audio/')) return 'audio';
  return classifyAttachmentPath(file.name);
}

export function agentAttachmentIcon(kind: PendingAgentAttachment['kind']): string {
  if (kind === 'image') return 'image-line';
  if (kind === 'video') return 'film-line';
  if (kind === 'audio') return 'music-2-line';
  return 'file-text-line';
}

export function formatAttachmentSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function attachmentFileSignature(file: File): string {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

export function revokeAttachmentPreviews(items: readonly PendingAgentAttachment[]): void {
  for (const item of items) {
    if (item.previewUrl) {
      try {
        URL.revokeObjectURL(item.previewUrl);
      } catch {
        // ignore revoke failures
      }
    }
  }
}

export function appendUniqueAttachments(
  previous: readonly PendingAgentAttachment[],
  incoming: readonly File[],
): { next: PendingAgentAttachment[]; hitLimit: boolean } {
  const existing = new Set(previous.map((item) => attachmentFileSignature(item.file)));
  const next = [...previous];
  let hitLimit = false;
  for (const file of incoming) {
    if (existing.has(attachmentFileSignature(file))) continue;
    if (next.length >= MAX_AGENT_ATTACHMENTS) {
      hitLimit = true;
      break;
    }
    const kind = classifyAgentAttachment(file);
    let previewUrl: string | null = null;
    if (kind === 'image' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      try {
        previewUrl = URL.createObjectURL(file);
      } catch {
        previewUrl = null;
      }
    }
    next.push({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      file,
      previewUrl,
      kind,
    });
    existing.add(attachmentFileSignature(file));
  }
  return { next, hitLimit };
}

export async function uploadAttachmentsToProject(
  projectId: string,
  files: readonly File[],
): Promise<{ uploadedPaths: string[]; failedCount: number }> {
  const uploadedPaths: string[] = [];
  let failedCount = 0;
  const isCloudMode = getCachedCloudDisklessMode();
  const directFiles: File[] = [];
  const legacyFiles: File[] = [];

  for (const file of files) {
    if (isCloudMode && isCloudDirectUploadFile(file)) {
      directFiles.push(file);
    } else {
      legacyFiles.push(file);
    }
  }

  if (directFiles.length > 0) {
    const reserved = new Set<string>();
    for (const file of directFiles) {
      const targetPath = buildProjectUploadTargetPath(file.name, 'assets', reserved);
      reserved.add(targetPath);
      try {
        const outcome = await uploadCloudProjectFile({ projectId, file, targetPath });
        if (outcome.status === 'imported' && outcome.path) {
          uploadedPaths.push(outcome.path);
        } else {
          failedCount += 1;
        }
      } catch {
        failedCount += 1;
      }
    }
  }

  if (legacyFiles.length > 0) {
    try {
      const formData = new FormData();
      for (const file of legacyFiles) {
        formData.append('file', file);
      }
      const res = await studioApiFetch(
        `/api/projects/${encodeURIComponent(projectId)}/upload?dir=assets`,
        { method: 'POST', body: formData },
      );
      if (res.ok) {
        const data = (await res.json().catch(() => ({}))) as { files?: string[] };
        const paths = Array.isArray(data.files) ? data.files : [];
        uploadedPaths.push(...paths);
        if (paths.length < legacyFiles.length) {
          failedCount += legacyFiles.length - paths.length;
        }
      } else {
        failedCount += legacyFiles.length;
      }
    } catch {
      failedCount += legacyFiles.length;
    }
  }

  return { uploadedPaths, failedCount };
}

export const ATTACHED_FILES_HEADER = 'Attached project files (already uploaded to this project):';

export interface MessageAttachmentRef {
  readonly path: string;
  readonly name: string;
  readonly kind: PendingAgentAttachment['kind'];
}

export function composePromptWithAttachments(
  prompt: string,
  uploadedPaths: readonly string[],
  fallbackPrompt: string,
): string {
  const base = prompt.trim() || fallbackPrompt;
  if (uploadedPaths.length === 0) return base;
  const list = uploadedPaths.map((p) => `- ${p}`).join('\n');
  return `${base}\n\n${ATTACHED_FILES_HEADER}\n${list}`;
}

export function parseMessageAttachments(content: string): {
  readonly text: string;
  readonly attachments: readonly MessageAttachmentRef[];
} {
  const markerIndex = content.lastIndexOf(ATTACHED_FILES_HEADER);
  if (markerIndex < 0) {
    return { text: content, attachments: [] };
  }
  const before = content.slice(0, markerIndex).trimEnd();
  const after = content.slice(markerIndex + ATTACHED_FILES_HEADER.length);
  const lines = after.split(/\r?\n/);
  const attachments: MessageAttachmentRef[] = [];
  const trailingLines: string[] = [];
  let parsingList = true;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      if (attachments.length > 0) parsingList = false;
      continue;
    }
    if (parsingList && trimmed.startsWith('- ')) {
      const filePath = trimmed.slice(2).trim().replace(/^\/+/, '');
      if (filePath) {
        const name = filePath.split('/').pop() || filePath;
        attachments.push({
          path: filePath,
          name,
          kind: classifyAttachmentPath(filePath),
        });
        continue;
      }
    }
    parsingList = false;
    trailingLines.push(rawLine);
  }

  if (attachments.length === 0) {
    return { text: content, attachments: [] };
  }

  const text = [before, trailingLines.join('\n').trim()].filter(Boolean).join('\n\n');
  return { text, attachments };
}
