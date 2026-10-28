import {
  buildTfidf,
  canonicalHash,
  cosine,
  sha256,
  tokenize,
  vectorize,
} from './similarity';
import { findDuplicate } from './duplicate-check';

describe('sha256', () => {
  it('is stable and differs for different bytes', () => {
    const a = sha256(Buffer.from('hello'));
    expect(a).toBe(sha256(Buffer.from('hello')));
    expect(a).not.toBe(sha256(Buffer.from('hello ')));
  });
});

describe('canonicalHash', () => {
  it('ignores case, punctuation and whitespace', () => {
    expect(canonicalHash('Hello,   World!')).toBe(canonicalHash('hello world'));
  });

  it('returns null for empty text', () => {
    expect(canonicalHash('  ...  ')).toBeNull();
  });
});

describe('tokenize', () => {
  it('drops stopwords and short words', () => {
    expect(tokenize('The quick brown fox is a test')).toEqual([
      'quick',
      'brown',
      'fox',
      'test',
    ]);
  });
});

describe('cosine', () => {
  it('is 1 for identical vectors, 0 for disjoint, 0 for empty', () => {
    const a = new Map([['x', 1]]);
    expect(cosine(a, new Map([['x', 1]]))).toBeCloseTo(1, 6);
    expect(cosine(a, new Map([['y', 1]]))).toBe(0);
    expect(cosine(new Map(), a)).toBe(0);
  });
});

describe('findDuplicate', () => {
  const base = {
    id: 'r1',
    title: 'Notes',
    checksumSha256: sha256(Buffer.from('doc')),
    canonicalHash: canonicalHash('lecture notes on graph theory'),
    extractedText:
      'lecture notes on graph theory covering shortest paths and spanning trees',
  };

  it('returns level 1 for identical bytes and skips later levels', () => {
    expect(findDuplicate(Buffer.from('doc'), null, [base])).toMatchObject({
      level: 1,
    });
  });

  it('returns level 2 when only formatting differs', () => {
    const hit = findDuplicate(
      Buffer.from('other bytes'),
      'Lecture Notes on Graph Theory',
      [base],
    );
    expect(hit).toMatchObject({ level: 2 });
  });

  it('returns level 3 when the text is very similar but changed', () => {
    const hit = findDuplicate(
      Buffer.from('third bytes'),
      'lecture notes on graph theory covering shortest paths, spanning trees and colouring',
      [base],
    );
    expect(hit).toMatchObject({ level: 3 });
    expect(
      (hit as { duplicates: { similarity: number }[] }).duplicates[0]
        .similarity,
    ).toBeGreaterThanOrEqual(0.8);
  });

  it('returns null for unrelated text and for files without text', () => {
    expect(
      findDuplicate(
        Buffer.from('x'),
        'completely different topic about databases',
        [base],
      ),
    ).toBeNull();
    expect(findDuplicate(Buffer.from('x'), null, [base])).toBeNull();
  });
});

describe('buildTfidf', () => {
  it('produces normalized vectors and a usable idf map', () => {
    const { idf, vectors } = buildTfidf(
      new Map([
        ['a', 'graph theory graph'],
        ['b', 'database systems'],
      ]),
    );
    expect(idf.get('graph')).toBeGreaterThan(0);
    expect(vectors.get('a')?.get('graph')).toBeGreaterThan(0);
    expect(vectorize('graph', idf).get('graph')).toBeGreaterThan(0);
  });
});
