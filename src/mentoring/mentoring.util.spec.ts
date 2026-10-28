import {
  badgeCodesFor,
  canRespond,
  canWithdraw,
  progressOf,
  scoreMentor,
} from './mentoring.util';
import { tagPositionWeight } from '../personalization/personalization.util';

describe('scoreMentor', () => {
  const mentor = {
    expertise: ['web-dev', 'devops'],
    courseCodes: ['CSC584'],
    program: 'CS230',
    ratingAvg: 5,
    ratingCount: 4,
    freeSlots: 1,
    responseHours: 0,
  };

  it('scores expertise positionally, weighting the primary tag most', () => {
    const primary = scoreMentor(mentor, { tags: ['web-dev'] });
    const secondary = scoreMentor(mentor, { tags: ['devops'] });
    expect(primary).toBeGreaterThan(secondary);
  });

  it('adds course, program, rating, capacity and response bonuses', () => {
    const bare = scoreMentor(
      {
        ...mentor,
        courseCodes: [],
        ratingCount: 0,
        ratingAvg: 0,
        freeSlots: 0,
        responseHours: null,
      },
      { tags: [] },
    );
    const full = scoreMentor(mentor, {
      tags: [],
      courseCode: 'csc584',
      program: 'cs230',
    });
    expect(full).toBeGreaterThan(bare);
  });

  it('gives no response credit at 72h or slower', () => {
    const slow = scoreMentor({ ...mentor, responseHours: 72 }, { tags: [] });
    const slower = scoreMentor({ ...mentor, responseHours: 200 }, { tags: [] });
    expect(slow).toBe(slower);
  });

  it('is deterministic', () => {
    expect(scoreMentor(mentor, { tags: ['web-dev'] })).toBe(
      scoreMentor(mentor, { tags: ['web-dev'] }),
    );
  });

  it('matches course codes case-insensitively', () => {
    expect(scoreMentor(mentor, { tags: [], courseCode: 'CSC584' })).toBe(
      scoreMentor(mentor, { tags: [], courseCode: 'csc584' }),
    );
  });
});

describe('progressOf', () => {
  it('sums steps and counts achieved goals', () => {
    expect(
      progressOf([
        { target: 4, progress: 4, isAchieved: true },
        { target: 6, progress: 3, isAchieved: false },
      ]),
    ).toEqual({
      percent: 70,
      goalsTotal: 2,
      goalsAchieved: 1,
      stepsDone: 7,
      stepsTotal: 10,
    });
  });

  it('reports zero percent with no goals', () => {
    expect(progressOf([]).percent).toBe(0);
  });
});

describe('badgeCodesFor', () => {
  const base = {
    acceptedRequests: 0,
    sessionsHeld: 0,
    completedMentorships: 0,
    ratingAvg: 0,
    ratingCount: 0,
    goalsAchieved: 0,
    menteeSessionsHeld: 0,
    menteeProgramsCompleted: 0,
  };

  it('awards nothing for a fresh user', () => {
    expect(badgeCodesFor(base)).toEqual([]);
  });

  it('awards mentor badges at their thresholds', () => {
    expect(
      badgeCodesFor({
        ...base,
        acceptedRequests: 1,
        sessionsHeld: 10,
        completedMentorships: 5,
        ratingAvg: 4.5,
        ratingCount: 3,
      }),
    ).toEqual([
      'MENTOR_FIRST_MENTEE',
      'MENTOR_TEN_SESSIONS',
      'MENTOR_FIVE_COMPLETED',
      'MENTOR_TOP_RATED',
    ]);
  });

  it('requires three reviews for the top-rated badge', () => {
    expect(badgeCodesFor({ ...base, ratingAvg: 5, ratingCount: 2 })).toEqual(
      [],
    );
  });

  it('awards mentee badges', () => {
    expect(
      badgeCodesFor({
        ...base,
        goalsAchieved: 1,
        menteeSessionsHeld: 5,
        menteeProgramsCompleted: 1,
      }),
    ).toEqual([
      'MENTEE_GOAL_ACHIEVED',
      'MENTEE_CONSISTENT_LEARNER',
      'MENTEE_FIRST_PROGRAM',
    ]);
  });
});

describe('session consent helpers', () => {
  const session = (over: Partial<Parameters<typeof canRespond>[0]> = {}) => ({
    id: 's1',
    status: 'PROPOSED' as const,
    proposedById: 'mentor',
    pendingScheduledAt: null,
    pendingProposedById: null,
    scheduledAt: new Date(),
    ...over,
  });

  it('lets only the other party confirm a proposal', () => {
    expect(canRespond(session(), 'mentee')).toBe(true);
    expect(canRespond(session(), 'mentor')).toBe(false);
  });

  it('lets only the proposer withdraw', () => {
    expect(canWithdraw(session(), 'mentor')).toBe(true);
    expect(canWithdraw(session(), 'mentee')).toBe(false);
  });

  it('uses the pending snapshot for a reschedule awaiting a decision', () => {
    const rescheduled = session({
      status: 'SCHEDULED',
      pendingScheduledAt: new Date(),
      pendingProposedById: 'mentor',
    });
    expect(canRespond(rescheduled, 'mentee')).toBe(true);
    expect(canRespond(rescheduled, 'mentor')).toBe(false);
  });

  it('blocks responding to a scheduled session with no pending reschedule', () => {
    expect(canRespond(session({ status: 'SCHEDULED' }), 'mentee')).toBe(false);
  });
});

describe('tagPositionWeight', () => {
  it('decays with index', () => {
    expect(tagPositionWeight(0)).toBe(1);
    expect(tagPositionWeight(1)).toBeCloseTo(0.8, 5);
  });
});
