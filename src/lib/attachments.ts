export const ATTACHMENT_BUCKET = 'acti-attachments';
export const MAX_IMAGE_ATTACHMENTS = 3;
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
export const SIGNED_URL_EXPIRES_IN = 60 * 15;

const UUID_SOURCE = '[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const UUID_PATTERN = new RegExp(`^${UUID_SOURCE}$`, 'i');
const LEGACY_SUPPORT_FORM_FILE = new RegExp(`^${UUID_SOURCE}-.+\\.(?:jpg|png|webp|gif)$`, 'i');

export const ALLOWED_IMAGE_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
];

export type StoredAttachment = {
  name: string;
  url: string;
  path?: string;
  mimeType: string;
  size: number;
};

export type InlineImageAttachment = {
  name: string;
  mimeType: string;
  data: string;
};

export type StoredImageAttachmentReference = {
  name: string;
  mimeType: string;
  path: string;
};

export type ChatImageAttachment =
  | InlineImageAttachment
  | StoredImageAttachmentReference;

export function isAllowedImageType(mimeType: string) {
  return ALLOWED_IMAGE_TYPES.includes(mimeType);
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function sanitizeFileName(fileName: string) {
  const normalized = fileName.normalize('NFKC').replace(/[\\/:*?"<>|#%{}[\]^~`]/g, '_');
  return normalized.replace(/\s+/g, '_').slice(0, 120) || 'attachment';
}

export function fileExtensionFromMimeType(mimeType: string) {
  switch (mimeType) {
    case 'image/jpeg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    case 'image/gif':
      return 'gif';
    default:
      return 'bin';
  }
}

export function formatAttachmentMarkdown(attachments: StoredAttachment[]) {
  if (attachments.length === 0) return '';

  return [
    '',
    '',
    '添付画像:',
    ...attachments.map((attachment) => {
      const label = `${attachment.name} (${formatBytes(attachment.size)})`;
      return `![${label}](${attachment.url})`;
    }),
  ].join('\n');
}

export function buildAttachmentViewUrl(path: string) {
  return `/api/attachments?path=${encodeURIComponent(path)}`;
}

export function getSupportAttachmentTicketId(path: string): string | null {
  const segments = path.split('/');
  const [scope, ticketId, folder] = segments;
  if (scope !== 'support' || !UUID_PATTERN.test(ticketId)) return null;

  const formUpload = segments.length === 4 && folder === 'form';
  const legacyFormUpload = segments.length === 3 && LEGACY_SUPPORT_FORM_FILE.test(folder);
  const inboundAttachment = segments.length >= 4 && folder === 'inbound';
  return formUpload || legacyFormUpload || inboundAttachment ? ticketId : null;
}

export function isSafeAttachmentPath(path: string) {
  if (
    path.length === 0 ||
    path.length > 600 ||
    path.includes('..') ||
    path.includes('\\')
  ) {
    return false;
  }

  const segments = path.split('/');
  if (!['chat', 'support'].includes(segments[0])) {
    return false;
  }
  if (segments.length < 4 && !getSupportAttachmentTicketId(path)) {
    return false;
  }

  return segments.slice(1).every(
    (segment) =>
      segment.length > 0 &&
      segment !== '.' &&
      !/[\u0000-\u001F\u007F]/u.test(segment)
  );
}

export function appendAttachmentMarkdown(content: string, attachments: StoredAttachment[]) {
  return `${content.trim()}${formatAttachmentMarkdown(attachments)}`.trim();
}

export function parseAttachmentMarkdown(content: string) {
  const attachments: Array<{ label: string; url: string }> = [];
  const imagePattern = /!\[([^\]]*)\]\(((?:\/api\/attachments\?path=|https?:\/\/)[^\s)]+)\)/g;
  let match: RegExpExecArray | null;

  while ((match = imagePattern.exec(content)) !== null) {
    attachments.push({
      label: match[1],
      url: match[2],
    });
  }

  const text = content
    .replace(/^添付画像:\s*$/gm, '')
    .replace(imagePattern, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { text, attachments };
}

export function stripAttachmentMarkdown(content: string) {
  return parseAttachmentMarkdown(content).text;
}
