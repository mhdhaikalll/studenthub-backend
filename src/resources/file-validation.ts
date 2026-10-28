import { randomUUID } from 'crypto';
import { extname } from 'path';
import { BadRequestException } from '@nestjs/common';

export const MAX_FILE_SIZE = 20 * 1024 * 1024;

// Multer enforces these while streaming the body, so an oversized upload is
// rejected with 413 before it is buffered. validateUpload() stays as the
// second line of defence for non-HTTP callers.
export const UPLOAD_LIMITS = {
  fileSize: MAX_FILE_SIZE,
  files: 1,
  fields: 20,
  parts: 25,
} as const;

// Extension drives extraction; the declared MIME is checked for consistency.
const ALLOWED: Record<string, string[]> = {
  pdf: ['application/pdf'],
  docx: [
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ],
  pptx: [
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ],
  csv: [
    'text/csv',
    'application/csv',
    'application/vnd.ms-excel',
    'text/plain',
  ],
  txt: ['text/plain'],
};

export interface ValidatedFile {
  extension: string;
  mimeType: string;
}

// Never trust the original filename: only the extension is read, and the stored key is generated.
export function validateUpload(file?: {
  originalname: string;
  mimetype: string;
  size: number;
}): ValidatedFile {
  if (!file) {
    throw new BadRequestException('File is required');
  }
  if (file.size > MAX_FILE_SIZE) {
    throw new BadRequestException(
      `File exceeds ${MAX_FILE_SIZE / 1024 / 1024}MB`,
    );
  }

  const extension = extname(file.originalname).slice(1).toLowerCase();
  const allowedMimes = ALLOWED[extension];
  if (!allowedMimes) {
    throw new BadRequestException('Unsupported file type');
  }
  if (!allowedMimes.includes(file.mimetype)) {
    throw new BadRequestException(
      'File MIME type does not match its extension',
    );
  }

  return { extension, mimeType: allowedMimes[0] };
}

// Server-generated key: resources/YYYY/<uuid>.<ext>
export function storageKey(extension: string): string {
  return `resources/${new Date().getUTCFullYear()}/${randomUUID()}.${extension}`;
}
