import {
  assetMediaUrl,
  assetVersion,
  type AssetReference,
  type LibraryAsset,
} from '../../../../shared/asset-library';
import {
  buildProjectUploadTargetPath,
  isCloudDirectUploadFile,
  uploadCloudProjectFile,
} from '../../hooks/cloudProjectUpload';
import { assetRequest } from '../../motion/assetClient';
import { getCachedCloudDisklessMode } from '../../utils/cloudRuntime';
import { studioApiFetch } from '../../utils/studioApiFetch';

export const MAX_AGENT_ATTACHMENTS = 8;
export const AGENT_ATTACHMENT_ACCEPT =
  'image/*,video/*,audio/*,.svg,.pdf,.txt,.md,.json,.csv,.woff,.woff2,.ttf,.otf';

export type PendingAttachmentKind = 'image' | 'video' | 'audio' | 'file';

export interface PendingLocalAttachment {
  readonly source: 'local';
  readonly id: string;
  readonly name: string;
  readonly size: number | null;
  readonly file: File;
  readonly previewUrl: string | null;
  readonly kind: PendingAttachmentKind;
}

export interface PendingLibraryAttachment {
  readonly source: 'library';
  readonly id: string;
  readonly assetId: string;
  readonly versionId: string;
  readonly name: string;
  readonly size: number | null;
  readonly previewUrl: string | null;
  readonly kind: PendingAttachmentKind;
  readonly viaMention?: boolean;
}

export type PendingAgentAttachment = PendingLocalAttachment | PendingLibraryAttachment;

export type ComposerSegment =
  | { readonly type: 'text'; readonly text: string }
  | { readonly type: 'mention'; readonly id: string; readonly attachment: PendingLibraryAttachment };

export type MessageTextPart =
  | { readonly type: 'text'; readonly text: string }
  | { readonly type: 'asset'; readonly label: string; readonly path: string; readonly kind: PendingAttachmentKind };

export function createLibraryAttachment(
  asset: LibraryAsset,
  versionIdOverride?: string,
  viaMention = false,
): PendingLibraryAttachment {
  const versionId = versionIdOverride || asset.currentVersionId;
  const key = libraryAttachmentKey(asset.id, versionId);
  const version = assetVersion(asset, versionId);
  const kind = classifyLibraryModality(asset.modality);
  return {
    source: 'library',
    id: `lib-${key}`,
    assetId: asset.id,
    versionId,
    name: asset.name || version?.filename || asset.id,
    size: typeof version?.bytes === 'number' ? version.bytes : null,
    previewUrl: kind === 'image' ? assetMediaUrl(asset.id, versionId) : null,
    kind,
    ...(viaMention ? { viaMention: true } : {}),
  };
}

export function collectUniqueLibraryMentions(
  segments: readonly ComposerSegment[],
): PendingLibraryAttachment[] {
  const seen = new Set<string>();
  const unique: PendingLibraryAttachment[] = [];
  for (const seg of segments) {
    if (seg.type !== 'mention') continue;
    const key = libraryAttachmentKey(seg.attachment.assetId, seg.attachment.versionId);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(seg.attachment);
  }
  return unique;
}

export function serializeComposerSegments(
  segments: readonly ComposerSegment[],
  pathByAssetKey: Readonly<Record<string, string>>,
): string {
  const chunks: string[] = [];
  for (const seg of segments) {
    if (seg.type === 'text') {
      chunks.push(seg.text);
      continue;
    }
    const key = libraryAttachmentKey(seg.attachment.assetId, seg.attachment.versionId);
    const safeLabel = seg.attachment.name.replace(/[\[\]\r\n]/g, '').trim() || seg.attachment.assetId;
    const importedPath = pathByAssetKey[key];
    if (importedPath) {
      chunks.push(`[@${safeLabel}](${importedPath})`);
    } else {
      chunks.push(`@${safeLabel}`);
    }
  }
  return chunks.join('').replace(/\u00A0/g, ' ').trim();
}

const INLINE_ASSET_REF_RE = /\[@([^\]]+)\]\((assets\/[^)\s]+)\)/g;

export function parseInlineAssetReferences(text: string): MessageTextPart[] {
  if (!text) return [];
  const parts: MessageTextPart[] = [];
  let lastIndex = 0;
  INLINE_ASSET_REF_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = INLINE_ASSET_REF_RE.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push({ type: 'text', text: text.slice(lastIndex, match.index) });
    }
    const label = match[1]!;
    const path = match[2]!;
    parts.push({
      type: 'asset',
      label,
      path,
      kind: classifyAttachmentPath(path),
    });
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) {
    parts.push({ type: 'text', text: text.slice(lastIndex) });
  }
  return parts;
}

export async function renameLibraryAsset(
  assetId: string,
  name: string,
): Promise<LibraryAsset | null> {
  const trimmed = name.trim();
  if (!trimmed) return null;
  const res = await assetRequest<{ asset?: LibraryAsset }>({
    action: 'rename',
    assetId,
    name: trimmed,
  });
  return res?.asset ?? null;
}

export interface ActiveAssetMention {
  readonly start: number;
  readonly end: number;
  readonly query: string;
}

const MENTION_BOUNDARY_RE = /[\s,，。！？!?;；:：(\[（【]/;

export function detectAssetMention(text: string, caretIndex: number): ActiveAssetMention | null {
  if (caretIndex <= 0 || caretIndex > text.length) return null;
  const before = text.slice(0, caretIndex);
  const atIndex = before.lastIndexOf('@');
  if (atIndex < 0) return null;
  if (atIndex > 0 && !MENTION_BOUNDARY_RE.test(before[atIndex - 1]!)) {
    return null;
  }
  const query = before.slice(atIndex + 1);
  if (query.length > 40 || /[\s@]/.test(query)) {
    return null;
  }
  return { start: atIndex, end: caretIndex, query };
}

export function removeMentionSpan(
  text: string,
  mention: Pick<ActiveAssetMention, 'start' | 'end'>,
): { readonly nextText: string; readonly nextCaret: number } {
  const before = text.slice(0, mention.start);
  const after = text.slice(mention.end);
  if (before.endsWith(' ') && after.startsWith(' ')) {
    return {
      nextText: `${before}${after.slice(1)}`,
      nextCaret: before.length,
    };
  }
  return {
    nextText: `${before}${after}`,
    nextCaret: before.length,
  };
}

export function libraryAttachmentKey(assetId: string, versionId: string): string {
  return `${assetId}/${versionId}`;
}

export function classifyAttachmentPath(filePath: string): PendingAttachmentKind {
  if (/\.(?:png|jpe?g|webp|gif|svg|avif)$/i.test(filePath)) return 'image';
  if (/\.(?:mp4|webm|mov|m4v|mkv|avi)$/i.test(filePath)) return 'video';
  if (/\.(?:mp3|wav|m4a|ogg|aac|flac)$/i.test(filePath)) return 'audio';
  return 'file';
}

export function classifyAgentAttachment(file: File): PendingAttachmentKind {
  if (file.type.startsWith('image/')) return 'image';
  if (file.type.startsWith('video/')) return 'video';
  if (file.type.startsWith('audio/')) return 'audio';
  return classifyAttachmentPath(file.name);
}

export function classifyLibraryModality(modality: LibraryAsset['modality']): PendingAttachmentKind {
  if (modality === 'image' || modality === 'video' || modality === 'audio') return modality;
  return 'file';
}

export function agentAttachmentIcon(kind: PendingAttachmentKind): string {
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
    if (item.source === 'local' && item.previewUrl) {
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
  const existing = new Set(
    previous
      .filter((item): item is PendingLocalAttachment => item.source === 'local')
      .map((item) => attachmentFileSignature(item.file)),
  );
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
      source: 'local',
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: file.name,
      size: file.size,
      file,
      previewUrl,
      kind,
    });
    existing.add(attachmentFileSignature(file));
  }
  return { next, hitLimit };
}

export function appendUniqueLibraryAttachments(
  previous: readonly PendingAgentAttachment[],
  incoming: readonly { readonly reference: AssetReference; readonly asset: LibraryAsset; readonly viaMention?: boolean }[],
): { next: PendingAgentAttachment[]; hitLimit: boolean; addedCount: number } {
  const existing = new Set(
    previous
      .filter((item): item is PendingLibraryAttachment => item.source === 'library')
      .map((item) => libraryAttachmentKey(item.assetId, item.versionId)),
  );
  const next = [...previous];
  let hitLimit = false;
  let addedCount = 0;
  for (const entry of incoming) {
    const versionId = entry.reference.versionId || entry.asset.currentVersionId;
    const key = libraryAttachmentKey(entry.reference.assetId, versionId);
    if (existing.has(key)) continue;
    if (next.length >= MAX_AGENT_ATTACHMENTS) {
      hitLimit = true;
      break;
    }
    const version = assetVersion(entry.asset, versionId);
    const kind = classifyLibraryModality(entry.asset.modality);
    next.push({
      source: 'library',
      id: `lib-${key}`,
      assetId: entry.reference.assetId,
      versionId,
      name: entry.asset.name || version?.filename || entry.reference.assetId,
      size: typeof version?.bytes === 'number' ? version.bytes : null,
      previewUrl: kind === 'image' ? assetMediaUrl(entry.reference.assetId, versionId) : null,
      kind,
      ...(entry.viaMention ? { viaMention: true } : {}),
    });
    existing.add(key);
    addedCount += 1;
  }
  return { next, hitLimit, addedCount };
}

type LibraryImportResultItem = {
  itemId?: string;
  assetId?: string;
  versionId?: string;
  path?: string;
  status?: string;
};

type LibraryImportResult = {
  projectId?: string;
  status?: string;
  item?: LibraryImportResultItem;
  items?: LibraryImportResultItem[];
};

export async function importLibraryAttachmentsToProject(
  projectId: string,
  items: readonly PendingLibraryAttachment[],
): Promise<{ importedPaths: string[]; pathByAssetKey: Record<string, string>; failedCount: number }> {
  const importedPaths: string[] = [];
  const pathByAssetKey: Record<string, string> = {};
  let failedCount = 0;
  for (const entry of items) {
    try {
      const requestId =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      const result = await assetRequest<LibraryImportResult>({
        action: 'import_to_project',
        projectId,
        requestId,
        assetId: entry.assetId,
        versionId: entry.versionId,
      });
      const expectedItemId = `library-${entry.assetId}-${entry.versionId}`;
      const matched =
        result.items?.find(
          (candidate) =>
            candidate.itemId === expectedItemId
            || candidate.itemId === entry.assetId
            || (candidate.assetId === entry.assetId && (!candidate.versionId || candidate.versionId === entry.versionId)),
        ) ?? result.item;
      const itemOk = matched?.status === 'completed' || matched?.status === 'imported';
      const resultOk = result.status === 'completed' || (result.status === undefined && Boolean(result.item));
      if (result.projectId === projectId && resultOk && itemOk && matched?.path) {
        importedPaths.push(matched.path);
        pathByAssetKey[libraryAttachmentKey(entry.assetId, entry.versionId)] = matched.path;
      } else {
        failedCount += 1;
      }
    } catch {
      failedCount += 1;
    }
  }
  return { importedPaths, pathByAssetKey, failedCount };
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
