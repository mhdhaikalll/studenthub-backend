import { createHash, randomUUID } from 'crypto';
import { mkdir, writeFile } from 'fs/promises';
import { dirname, join } from 'path';
import type { FileType } from '../seed-data/academics';

export interface WrittenFile {
  fileKey: string;
  fileName: string;
  fileType: FileType;
  fileSize: number;
  checksumSha256: string;
  extractedText: string;
}

// Minimal PDF 1.4: catalog, page tree, one page, one text stream, one font.
// A real viewer opens it, so a seeded download is not a 0-byte stub.
function buildPdf(lines: string[]): Buffer {
  const escapePdf = (value: string) =>
    value.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

  const content = [
    'BT',
    '/F1 11 Tf',
    '16 TL',
    '40 800 Td',
    ...lines.slice(0, 45).map((line) => `(${escapePdf(line)}) Tj T*`),
    'ET',
  ].join('\n');

  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });

  const xrefOffset = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(pdf, 'latin1');
}

function buildCsv(body: string[]): Buffer {
  const rows = [
    ['no', 'topic', 'notes'],
    ...body.map((line, index) => [
      String(index + 1),
      line,
      'covered in lecture',
    ]),
  ];
  const quote = (value: string) =>
    /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
  return Buffer.from(
    rows.map((row) => row.map(quote).join(',')).join('\n') + '\n',
    'utf8',
  );
}

export function buildResourceBytes(
  fileType: FileType,
  title: string,
  body: string[],
): Buffer {
  if (fileType === 'pdf') {
    return buildPdf([title, '', ...body]);
  }
  if (fileType === 'csv') {
    return buildCsv(body);
  }
  return Buffer.from([title, '', ...body].join('\n') + '\n', 'utf8');
}

// `resources/<year>/<uuid>.<ext>`, the same shape src/resources/file-validation.ts
// generates, so a seeded row is indistinguishable from a real upload.
export function storageKeyFor(extension: string): string {
  return `resources/${new Date().getUTCFullYear()}/${randomUUID()}.${extension}`;
}

export interface WrittenResourceFile extends WrittenFile {
  absolutePath: string;
}

export async function writeResourceFile(input: {
  root: string;
  fileType: FileType;
  fileName: string;
  title: string;
  body: string[];
}): Promise<WrittenResourceFile> {
  const bytes = buildResourceBytes(input.fileType, input.title, input.body);
  const fileKey = storageKeyFor(input.fileType);
  const absolutePath = join(input.root, ...fileKey.split('/'));

  await mkdir(dirname(absolutePath), { recursive: true });
  await writeFile(absolutePath, bytes);

  return {
    fileKey,
    absolutePath,
    fileName: input.fileName,
    fileType: input.fileType,
    fileSize: bytes.byteLength,
    checksumSha256: createHash('sha256').update(bytes).digest('hex'),
    extractedText: input.body.join('\n'),
  };
}
