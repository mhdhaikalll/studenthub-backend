import {
  badgeCodesFor,
  canRespond,
  canWithdraw,
  mentorMatchLevel,
  mentorMatchScore,
  progressOf,
  scoreMentor,
} from './mentoring.util';
import { tagPositionWeight } from '../personalization/personalization.util';
import { MENTOR_WEIGHTS } from './mentoring.constants';

const affinity = (entries: [string, number][]) => new Map(entries);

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
    const primary = scoreMentor(mentor, {
      affinity: affinity([['web-dev', 1]]),
    });
    const secondary = scoreMentor(mentor, {
      affinity: affinity([['devops', 1]]),
    });
    expect(primary).toBeGreaterThan(secondary);
  });

  it('weights a strong affinity tag above a weak one', () => {
    const strong = scoreMentor(mentor, {
      affinity: affinity([['web-dev', 1]]),
    });
    const weak = scoreMentor(mentor, {
      affinity: affinity([['web-dev', 0.1]]),
    });
    expect(strong).toBeGreaterThan(weak);
  });

  it('scores no expertise for a mentor with no matching tag', () => {
    const matched = scoreMentor(mentor, {
      affinity: affinity([['web-dev', 1]]),
    });
    const unmatched = scoreMentor(mentor, {
      affinity: affinity([['gardening', 1]]),
    });
    expect(matched).toBeGreaterThan(unmatched);
  });

  it('adds course, program, rating, capacity and response bonuses', () => {
    const empty = affinity([]);
    const bare = scoreMentor(
      {
        ...mentor,
        courseCodes: [],
        ratingCount: 0,
        ratingAvg: 0,
        freeSlots: 0,
        responseHours: null,
      },
      { affinity: empty },
    );
    const full = scoreMentor(mentor, {
      affinity: empty,
      courseCode: 'csc584',
      program: 'cs230',
    });
    expect(full).toBeGreaterThan(bare);
  });

  it('gives no response credit at 72h or slower', () => {
    const empty = affinity([]);
    const slow = scoreMentor(
      { ...mentor, responseHours: 72 },
      { affinity: empty },
    );
    const slower = scoreMentor(
      { ...mentor, responseHours: 200 },
      { affinity: empty },
    );
    expect(slow).toBe(slower);
  });

  it('is deterministic', () => {
    const context = { affinity: affinity([['web-dev', 1]]) };
    expect(scoreMentor(mentor, context)).toBe(scoreMentor(mentor, context));
  });

  it('matches course codes case-insensitively', () => {
    const empty = affinity([]);
    expect(scoreMentor(mentor, { affinity: empty, courseCode: 'CSC584' })).toBe(
      scoreMentor(mentor, { affinity: empty, courseCode: 'csc584' }),
    );
  });
});

describe('scoreMentor weighted sum model', () => {
  const base = {
    expertise: ['web-dev', 'devops', 'ui', 'db', 'cloud'],
    courseCodes: ['CSC584'],
    program: 'CS230',
    ratingAvg: 5,
    ratingCount: 100,
    freeSlots: 1,
    responseHours: 0,
  };

  it('has weights that sum to 1', () => {
    const total = Object.values(MENTOR_WEIGHTS).reduce((a, b) => a + b, 0);
    expect(total).toBeCloseTo(1, 10);
  });

  it('reaches 1 only for a perfect match and stays within 0..1', () => {
    const perfect = scoreMentor(
      { ...base, ratingAvg: 5, ratingCount: 100000 },
      {
        affinity: affinity(base.expertise.map((tag) => [tag, 1])),
        courseCode: 'CSC584',
        program: 'CS230',
      },
    );
    expect(perfect).toBeGreaterThan(0.99);
    expect(perfect).toBeLessThanOrEqual(1);
    expect(
      scoreMentor(
        { ...base, courseCodes: [], freeSlots: 0, responseHours: 500 },
        { affinity: affinity([]) },
      ),
    ).toBeGreaterThanOrEqual(0);
  });

  it('does not reward listing more tags over being a specialist', () => {
    const viewer = affinity([['web-dev', 1]]);
    const specialist = scoreMentor(
      { ...base, expertise: ['web-dev'] },
      { affinity: viewer },
    );
    const generalist = scoreMentor(base, { affinity: viewer });
    expect(specialist).toBeGreaterThan(generalist);
  });

  it('shrinks a thin rating record toward the prior', () => {
    const empty = { affinity: affinity([]) };
    const one = scoreMentor({ ...base, ratingCount: 1 }, empty);
    const many = scoreMentor({ ...base, ratingCount: 100 }, empty);
    expect(many).toBeGreaterThan(one);
  });

  it('treats no reviews as neutral, not as the worst rating', () => {
    const empty = { affinity: affinity([]) };
    const none = scoreMentor({ ...base, ratingCount: 0, ratingAvg: 0 }, empty);
    const poor = scoreMentor({ ...base, ratingCount: 50, ratingAvg: 1 }, empty);
    expect(none).toBeGreaterThan(poor);
  });
});

describe('scoreMentor course matching', () => {
  const mentor = {
    expertise: [],
    courseCodes: ['CSC584'],
    program: 'CS230',
    ratingAvg: 0,
    ratingCount: 0,
    freeSlots: 1,
    responseHours: null,
  };
  const empty = affinity([]);

  it('credits an inferred course the viewer works in', () => {
    const none = scoreMentor(mentor, { affinity: empty });
    const inferred = scoreMentor(mentor, {
      affinity: empty,
      courseCodes: ['csc584', 'mat133'],
    });
    expect(inferred).toBeGreaterThan(none);
  });

  it('lets an explicit course override the inferred ones', () => {
    const explicitOther = scoreMentor(mentor, {
      affinity: empty,
      courseCode: 'MAT133',
      courseCodes: ['CSC584'],
    });
    expect(explicitOther).toBe(scoreMentor(mentor, { affinity: empty }));
  });
});

describe('mentorMatchLevel', () => {
  it('labels scores by the observed spread', () => {
    expect(mentorMatchLevel(0.65)).toBe('STRONG');
    expect(mentorMatchLevel(0.5)).toBe('STRONG');
    expect(mentorMatchLevel(0.4)).toBe('GOOD');
    expect(mentorMatchLevel(0.35)).toBe('GOOD');
    expect(mentorMatchLevel(0.23)).toBe('FAIR');
  });
});

describe('mentorMatchScore', () => {
  it('bounds a score to 0..1', () => {
    expect(mentorMatchScore(0)).toBe(0);
    expect(mentorMatchScore(0.4567)).toBe(0.457);
    expect(mentorMatchScore(1000)).toBe(1);
    expect(mentorMatchScore(-1)).toBe(0);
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
