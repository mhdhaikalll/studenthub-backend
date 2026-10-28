import { createHash } from 'crypto';

// Level 2: strip formatting noise so a re-saved document still collides.
export function canonicalize(text: string): string {
  return text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[^\p{L}\p{N} ]/gu, '')
    .trim();
}

export function canonicalHash(text: string): string | null {
  const canonical = canonicalize(text);
  return canonical
    ? createHash('sha256').update(canonical).digest('hex')
    : null;
}

export function sha256(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}

const STOPWORDS = new Set(
  'a an the and or but if then than that this these those of to in on at by for with from as is are was were be been being it its into over under about after before between during not no such can may will would should could'.split(
    ' ',
  ),
);

export function tokenize(text: string): string[] {
  return canonicalize(text)
    .split(' ')
    .filter((word) => word.length > 2 && !STOPWORDS.has(word));
}

export interface TfidfCorpus {
  idf: Map<string, number>;
  vectors: Map<string, Map<string, number>>;
}

export function buildTfidf(documents: Map<string, string>): TfidfCorpus {
  const tokensById = new Map<string, string[]>();
  const docFrequency = new Map<string, number>();

  for (const [id, text] of documents) {
    const tokens = tokenize(text);
    tokensById.set(id, tokens);
    for (const token of new Set(tokens)) {
      docFrequency.set(token, (docFrequency.get(token) ?? 0) + 1);
    }
  }

  const total = Math.max(1, documents.size);
  const idf = new Map<string, number>();
  for (const [token, count] of docFrequency) {
    idf.set(token, Math.log((1 + total) / (1 + count)) + 1);
  }

  const vectors = new Map<string, Map<string, number>>();
  for (const [id, tokens] of tokensById) {
    const counts = new Map<string, number>();
    for (const token of tokens) {
      counts.set(token, (counts.get(token) ?? 0) + 1);
    }

    const vector = new Map<string, number>();
    for (const [token, count] of counts) {
      vector.set(token, (count / tokens.length) * (idf.get(token) ?? 0));
    }
    vectors.set(id, vector);
  }

  return { idf, vectors };
}

export function vectorize(
  text: string,
  idf: Map<string, number>,
): Map<string, number> {
  const tokens = tokenize(text);
  if (!tokens.length) {
    return new Map();
  }

  const counts = new Map<string, number>();
  for (const token of tokens) {
    counts.set(token, (counts.get(token) ?? 0) + 1);
  }

  const vector = new Map<string, number>();
  for (const [token, count] of counts) {
    // Tokens unseen in the corpus still get the max idf so a fresh word counts.
    vector.set(
      token,
      (count / tokens.length) * (idf.get(token) ?? Math.log(2) + 1),
    );
  }
  return vector;
}

export function cosine(a: Map<string, number>, b: Map<string, number>): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (const [token, weight] of a) {
    normA += weight * weight;
    const other = b.get(token);
    if (other) {
      dot += weight * other;
    }
  }
  for (const weight of b.values()) {
    normB += weight * weight;
  }

  return normA && normB ? dot / (Math.sqrt(normA) * Math.sqrt(normB)) : 0;
}
