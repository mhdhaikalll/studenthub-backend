import { Prisma } from '@prisma/client';
import {
  buildTfidf,
  canonicalHash,
  cosine,
  sha256,
  vectorize,
} from './similarity';

export const SIMILARITY_THRESHOLD = 0.8;

export interface DuplicateCandidate {
  id: string;
  title: string;
  checksumSha256: string;
  canonicalHash: string | null;
  extractedText: string | null;
}

export type DuplicateHit =
  | { level: 1; duplicates: { id: string; title: string }[] }
  | { level: 2; duplicates: { id: string; title: string }[] }
  | {
      level: 3;
      duplicates: { id: string; title: string; similarity: number }[];
    };

export const CANDIDATE_SELECT = {
  id: true,
  title: true,
  checksumSha256: true,
  canonicalHash: true,
  extractedText: true,
} satisfies Prisma.ResourceSelect;

const brief = (row: DuplicateCandidate) => ({ id: row.id, title: row.title });

// Levels short-circuit: an exact match skips the corpus scan entirely.
export function findDuplicate(
  buffer: Buffer,
  text: string | null,
  candidates: DuplicateCandidate[],
): DuplicateHit | null {
  const checksum = sha256(buffer);

  const exact = candidates.filter((row) => row.checksumSha256 === checksum);
  if (exact.length) {
    return { level: 1, duplicates: exact.map(brief) };
  }

  if (!text) {
    return null;
  }

  const hash = canonicalHash(text);
  const near = hash
    ? candidates.filter((row) => row.canonicalHash === hash)
    : [];
  if (near.length) {
    return { level: 2, duplicates: near.map(brief) };
  }

  // Level 3: TF-IDF cosine against the stored corpus of already-extracted texts.
  const corpusDocs = new Map(
    candidates
      .filter((row) => row.extractedText)
      .map((row) => [row.id, row.extractedText as string]),
  );
  if (!corpusDocs.size) {
    return null;
  }

  const { idf } = buildTfidf(corpusDocs);
  const incoming = vectorize(text, idf);

  const similar = candidates.flatMap((row) => {
    if (!row.extractedText) {
      return [];
    }
    const stored = vectorize(row.extractedText, idf);
    const similarity = cosine(incoming, stored);
    return similarity >= SIMILARITY_THRESHOLD
      ? [{ ...brief(row), similarity }]
      : [];
  });

  return similar.length ? { level: 3, duplicates: similar } : null;
}
