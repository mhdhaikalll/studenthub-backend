import { resolve } from 'path';
import { COUNTS } from './counts';
import { FILE_TYPES, RESOURCE_CATEGORIES, TAGS } from '../seed-data/academics';
import { RESOURCE_DESCRIPTIONS, RESOURCE_TOPICS } from '../seed-data/content';
import { writeResourceFile } from './files';
import { appendLedger, Db, rebuildBalances } from './ledger';
import type { SeededUser } from './users';
import type { Rng } from './random';

export interface SeededResource {
  id: string;
  uploaderId: string;
  fileKey: string;
  checksumSha256: string;
  tags: string[];
  title: string;
  createdAt: Date;
}

const slug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, '-');

export function uploadRoot(): string {
  return resolve(process.cwd(), process.env.UPLOAD_DIR ?? 'upload');
}

export async function seedResources(
  db: Db,
  rng: Rng,
  students: SeededUser[],
): Promise<SeededResource[]> {
  const root = uploadRoot();

  // ~4 uploads each, but some students upload nothing and a few upload more, so
  // the catalogue does not look uniformly generated.
  const buckets: number[] = [];
  for (let i = 0; i < COUNTS.resources; i += 1) {
    buckets.push(i % students.length);
  }
  const uploaderOrder = rng.shuffle(buckets);

  const rows: {
    uploaderId: string;
    title: string;
    description: string;
    fileUrl: string;
    fileKey: string;
    fileName: string;
    fileType: string;
    fileSize: number;
    checksumSha256: string;
    canonicalHash: null;
    extractedText: string;
    courseCode: string;
    category: string;
    tags: string[];
    createdAt: Date;
  }[] = [];

  for (let i = 0; i < COUNTS.resources; i += 1) {
    const uploader = students[uploaderOrder[i]];
    const tag = rng.pick(TAGS);
    const topic = rng.pick(RESOURCE_TOPICS[tag] ?? [tag]);
    const category = rng.pick(RESOURCE_CATEGORIES);
    const fileType = rng.pick(FILE_TYPES);
    const course = uploader.courseCode;
    const title = `${category} — ${topic}`;
    const body = [
      `${title}`,
      `Course: ${course}`,
      `Uploaded by a UiTM student for revision purposes.`,
      '',
      ...RESOURCE_TOPICS[tag]
        .slice(0, 8)
        .map((line, index) => `${index + 1}. ${line}`),
    ];
    const fileName = `${course}-${slug(category)}-${slug(topic)}.${fileType}`;

    const written = await writeResourceFile({
      root,
      fileType,
      fileName,
      title,
      body,
    });

    rows.push({
      uploaderId: uploader.id,
      title,
      description: rng.pick(RESOURCE_DESCRIPTIONS),
      fileUrl: written.fileKey,
      fileKey: written.fileKey,
      fileName,
      fileType,
      fileSize: written.fileSize,
      checksumSha256: written.checksumSha256,
      canonicalHash: null,
      extractedText: written.extractedText,
      courseCode: course,
      category,
      tags: [
        tag,
        ...(rng.chance(0.5) ? [rng.pick(TAGS.filter((t) => t !== tag))] : []),
      ].slice(0, 4),
      createdAt: new Date(Date.now() - (COUNTS.resources - i) * 3_600_000 * 8),
    });
  }

  const created = await db.resource.createManyAndReturn({
    data: rows,
    select: {
      id: true,
      uploaderId: true,
      fileKey: true,
      checksumSha256: true,
      tags: true,
      title: true,
      createdAt: true,
    },
  });

  const byChecksum = new Map(created.map((row) => [row.checksumSha256, row]));

  await appendLedger(
    db,
    rows.map((row) => {
      const createdRow = byChecksum.get(row.checksumSha256)!;
      return {
        userId: row.uploaderId,
        type: 'UPLOAD_REWARD' as const,
        amount: 2,
        createdAt: createdRow.createdAt,
        resourceId: createdRow.id,
        checksumSha256: createdRow.checksumSha256,
      };
    }),
  );

  await rebuildBalances(db, [...new Set(students.map((s) => s.id))]);

  return created;
}
