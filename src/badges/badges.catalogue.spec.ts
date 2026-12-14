import { badgeCodesFor } from '../mentoring/mentoring.util';
import { contentBadgeCodes } from './badge-counters.service';
import { BADGE_CATALOGUE, isRevocable } from './badges.catalogue';

const ZERO = {
  acceptedRequests: 0,
  sessionsHeld: 0,
  completedMentorships: 0,
  ratingAvg: 0,
  ratingCount: 0,
  goalsAchieved: 0,
  menteeSessionsHeld: 0,
  menteeProgramsCompleted: 0,
};

describe('BADGE_CATALOGUE', () => {
  it('has unique codes', () => {
    const codes = BADGE_CATALOGUE.map((entry) => entry.code);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('gives an audience to mentoring badges only', () => {
    for (const entry of BADGE_CATALOGUE) {
      expect(entry.audience === null).toBe(entry.category !== 'MENTORING');
    }
  });

  // target is what the progress bar shows; badgeCodesFor is what awards.
  // They must agree exactly: one below the target awards nothing, the target awards.
  it.each(
    BADGE_CATALOGUE.filter(
      (entry) => entry.category === 'MENTORING' && entry.metric,
    ).map((entry) => [entry.code, entry] as const),
  )('%s target matches badgeCodesFor', (code, entry) => {
    const below = { ...ZERO, [entry.metric!]: entry.target! - 1 };
    const at = { ...ZERO, [entry.metric!]: entry.target! };
    expect(badgeCodesFor(below)).not.toContain(code);
    expect(badgeCodesFor(at)).toContain(code);
  });

  it.each([
    ['USEFUL_QUESTION', 'bestQuestionScore'],
    ['SHARED_RESOURCE', 'bestResourceDownloaders'],
  ] as const)('%s target matches contentBadgeCodes', (code, metric) => {
    const entry = BADGE_CATALOGUE.find((row) => row.code === code)!;
    const none = { bestQuestionScore: 0, bestResourceDownloaders: 0 };
    const all = (n: number) => {
      const codes = contentBadgeCodes({ ...none, [metric]: n });
      return [...codes.DISCUSSIONS, ...codes.RESOURCES];
    };
    expect(entry.metric).toBe(metric);
    expect(all(entry.target! - 1)).not.toContain(code);
    expect(all(entry.target!)).toContain(code);
  });

  it('never revokes mentoring badges', () => {
    expect(isRevocable('MENTORING')).toBe(false);
    expect(isRevocable('DISCUSSIONS')).toBe(true);
    expect(isRevocable('RESOURCES')).toBe(true);
  });
});
