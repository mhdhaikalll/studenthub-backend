import { normalizeContentTags, normalizeInterests, normalizeTag } from './tags';

describe('normalizeTag', () => {
  it('canonicalizes separators, casing and leading hash', () => {
    expect(normalizeTag('#DevOps')).toBe('devops');
    expect(normalizeTag(' Web Dev ')).toBe('web-dev');
    expect(normalizeTag('machine_learning')).toBe('machine-learning');
    expect(normalizeTag('UI--UX')).toBe('ui-ux');
  });

  it('truncates to 24 characters without a trailing hyphen', () => {
    expect(normalizeTag('a'.repeat(30))).toHaveLength(24);
    expect(normalizeTag('abcdefghijklmnopqrstuvwx yz')).toBe(
      'abcdefghijklmnopqrstuvwx',
    );
  });
});

describe('normalizeContentTags', () => {
  it('dedupes in order and caps at 5', () => {
    expect(
      normalizeContentTags(['Web Dev', 'web-dev', 'a', 'b', 'c', 'd']),
    ).toEqual(['web-dev', 'a', 'b', 'c', 'd']);
  });
});

describe('normalizeInterests', () => {
  it('prefixes slugs with # and caps at 10', () => {
    const result = normalizeInterests(['DevOps', '#Data Science', 'devops']);
    expect(result).toEqual(['#devops', '#data-science']);
    expect(
      normalizeInterests(Array.from({ length: 12 }, (_, i) => `t${i}`)),
    ).toHaveLength(10);
  });
});
