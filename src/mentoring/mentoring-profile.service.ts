import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { MentoringLevel, Prisma } from '@prisma/client';
import { normalizeContentTags, normalizeTag } from '../common/tags';
import { PrismaService } from '../prisma/prisma.service';
import { PersonalizationService } from '../personalization/personalization.service';
import { CANDIDATE_TAG_LIMIT } from '../personalization/personalization.constants';
import type { AffinityMap } from '../personalization/personalization.types';
import { affinityKeys } from '../personalization/personalized-feed';
import { rankBy } from '../personalization/personalization.util';
import {
  DEFAULT_AVAILABILITY_DAYS,
  MAX_AVAILABILITY_DAYS,
  MAX_MENTEES_LIMIT,
} from './mentoring.constants';
import {
  addDays,
  dateKeysBetween,
  isValidDateKey,
  minutesOf,
  toUtc,
  todayKey,
  weekdayOf,
} from './mentoring.time';
import {
  mentorMatchLevel,
  mentorMatchScore,
  scoreMentor,
} from './mentoring.util';
import {
  CreateProfileDto,
  DiscoverMentorsDto,
  UpdateProfileDto,
} from './dto/profile.dto';

const SLOT_SELECT = {
  id: true,
  weekday: true,
  startTime: true,
  endTime: true,
} satisfies Prisma.MentoringSlotSelect;

// Activity rows sampled per source, and courses kept, when inferring a viewer's
// courses (the platform has no enrolment table).
const INFERRED_COURSE_SAMPLE = 20;
const INFERRED_COURSE_LIMIT = 3;

const PROFILE_INCLUDE = {
  user: {
    select: {
      id: true,
      fullName: true,
      avatarUrl: true,
      program: true,
      yearOfStudy: true,
    },
  },
} satisfies Prisma.MentoringProfileInclude;

const CARD_SELECT = {
  id: true,
  userId: true,
  expertise: true,
  description: true,
  availability: true,
  level: true,
  courseCodes: true,
  maxMentees: true,
  isActive: true,
  ratingAvg: true,
  ratingCount: true,
  sessionsHeld: true,
  completedMentorships: true,
  responseCount: true,
  responseHoursTotal: true,
  createdAt: true,
  user: {
    select: {
      id: true,
      fullName: true,
      avatarUrl: true,
      program: true,
      yearOfStudy: true,
    },
  },
} satisfies Prisma.MentoringProfileSelect;

type Card = Prisma.MentoringProfileGetPayload<{ select: typeof CARD_SELECT }>;

@Injectable()
export class MentoringProfileService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly personalization: PersonalizationService,
  ) {}

  async create(userId: string, dto: CreateProfileDto) {
    const expertise = this.requireExpertise(dto.expertise);
    const slots = this.validatedSlots(dto.slots);

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.mentoringProfile.create({
          data: {
            userId,
            expertise,
            description: dto.description,
            availability: dto.availability,
            level: dto.level,
            courseCodes: this.upperCodes(dto.courseCodes),
            maxMentees: dto.maxMentees ?? MAX_MENTEES_LIMIT,
          },
        });
        if (slots.length) {
          await tx.mentoringSlot.createMany({
            data: slots.map((slot) => ({ ...slot, userId })),
          });
        }
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Mentoring profile already exists');
      }
      throw error;
    }

    return this.envelope(userId);
  }

  // Absence is a normal state, not a 404.
  async mine(userId: string) {
    return this.envelope(userId);
  }

  async update(userId: string, dto: UpdateProfileDto) {
    const existing = await this.prisma.mentoringProfile.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!existing) {
      throw new NotFoundException('Mentoring profile not found');
    }

    if (dto.maxMentees !== undefined) {
      const active = await this.prisma.mentoringWorkspace.count({
        where: { mentorId: userId, status: 'ACTIVE' },
      });
      if (dto.maxMentees < active) {
        throw new BadRequestException(
          'Capacity cannot be lower than the mentees already assigned',
        );
      }
    }

    const slots =
      dto.slots === undefined ? undefined : this.validatedSlots(dto.slots);

    await this.prisma.$transaction(async (tx) => {
      await tx.mentoringProfile.update({
        where: { userId },
        data: {
          ...(dto.expertise !== undefined
            ? { expertise: this.requireExpertise(dto.expertise) }
            : {}),
          ...(dto.description !== undefined
            ? { description: dto.description }
            : {}),
          ...(dto.availability !== undefined
            ? { availability: dto.availability }
            : {}),
          ...(dto.level !== undefined ? { level: dto.level } : {}),
          ...(dto.courseCodes !== undefined
            ? { courseCodes: this.upperCodes(dto.courseCodes) }
            : {}),
          ...(dto.maxMentees !== undefined
            ? { maxMentees: dto.maxMentees }
            : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
      });

      if (slots !== undefined) {
        await tx.mentoringSlot.deleteMany({ where: { userId } });
        if (slots.length) {
          await tx.mentoringSlot.createMany({
            data: slots.map((slot) => ({ ...slot, userId })),
          });
        }
      }
    });

    return this.envelope(userId);
  }

  async deactivate(userId: string) {
    await this.prisma.mentoringProfile.updateMany({
      where: { userId },
      data: { isActive: false },
    });
    return this.envelope(userId);
  }

  async slots(userId: string) {
    return this.prisma.mentoringSlot.findMany({
      where: { userId },
      select: SLOT_SELECT,
      orderBy: [{ weekday: 'asc' }, { startTime: 'asc' }],
    });
  }

  // Concrete bookable windows: weekly slots expanded, past and busy ones removed.
  async availability(userId: string, from?: string, to?: string) {
    const profile = await this.prisma.mentoringProfile.findFirst({
      where: { userId, isActive: true },
      select: { id: true },
    });
    if (!profile) {
      throw new NotFoundException('Mentor not found');
    }
    const mentorSlots = await this.slots(userId);

    const startKey = from ?? todayKey();
    if (!isValidDateKey(startKey)) {
      throw new BadRequestException('Invalid from date');
    }

    const lastKey = to ?? addDays(startKey, DEFAULT_AVAILABILITY_DAYS - 1);
    if (!isValidDateKey(lastKey)) {
      throw new BadRequestException('Invalid to date');
    }
    if (lastKey < startKey) {
      throw new BadRequestException('to must not be before from');
    }
    const days = dateKeysBetween(startKey, lastKey);
    if (days.length > MAX_AVAILABILITY_DAYS) {
      throw new BadRequestException(
        `Range cannot exceed ${MAX_AVAILABILITY_DAYS} days`,
      );
    }

    const busy = await this.prisma.mentoringSession.findMany({
      where: {
        mentorId: userId,
        status: { in: ['PROPOSED', 'SCHEDULED'] },
        scheduledAt: {
          gte: toUtc(startKey, '00:00'),
          lte: toUtc(lastKey, '23:59'),
        },
      },
      select: { scheduledAt: true, durationMinutes: true },
    });

    const now = Date.now();
    const windows = days.flatMap((date) => {
      const weekday = weekdayOf(toUtc(date, '12:00'));
      return mentorSlots
        .filter((slot) => slot.weekday === weekday)
        .flatMap((slot) => {
          const start = toUtc(date, slot.startTime);
          const end = toUtc(date, slot.endTime);
          if (end.getTime() <= now) {
            return [];
          }
          const blocked = busy.some((session) => {
            const busyEnd = new Date(
              session.scheduledAt.getTime() + session.durationMinutes * 60_000,
            );
            return session.scheduledAt < end && busyEnd > start;
          });
          return blocked
            ? []
            : [
                {
                  date,
                  weekday,
                  startTime: slot.startTime,
                  endTime: slot.endTime,
                },
              ];
        });
    });

    return {
      timezone: 'Asia/Kuala_Lumpur',
      from: startKey,
      to: lastKey,
      slots: mentorSlots,
      windows,
    };
  }

  async discover(query: DiscoverMentorsDto, viewerId?: string) {
    if (query.availableAfter && query.availableWeekday === undefined) {
      throw new BadRequestException('availableAfter requires availableWeekday');
    }

    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where = await this.discoveryWhere(query, viewerId);
    const sort = query.sort ?? (viewerId ? 'relevance' : 'recent');

    if (sort === 'relevance' && viewerId) {
      const affinity = await this.personalization.affinityFor(viewerId);
      if (affinity.size) {
        return this.rankedMentorPage(where, affinity, {
          page,
          limit,
          courseCode: query.course,
          courseCodes: query.course
            ? []
            : await this.viewerCourseCodes(viewerId),
          program: query.program,
        });
      }
    }

    const orderBy: Prisma.MentoringProfileOrderByWithRelationInput[] =
      sort === 'rating'
        ? [{ ratingAvg: 'desc' }, { ratingCount: 'desc' }, { id: 'asc' }]
        : sort === 'experienced'
          ? [
              { sessionsHeld: 'desc' },
              { completedMentorships: 'desc' },
              { id: 'asc' },
            ]
          : [{ createdAt: 'desc' }, { id: 'asc' }];

    const [total, rows] = await Promise.all([
      this.prisma.mentoringProfile.count({ where }),
      this.prisma.mentoringProfile.findMany({
        where,
        select: CARD_SELECT,
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return {
      data: rows.map((row) => this.card(row, 'MENTOR')),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        personalized: false,
        candidateWindow: 0,
      },
    };
  }

  async detail(userId: string, viewerId?: string) {
    if (viewerId) {
      const blocked = await this.isBlockedPair(viewerId, userId);
      if (blocked) {
        throw new NotFoundException('Mentor not found');
      }
    }

    const profile = await this.prisma.mentoringProfile.findFirst({
      where: { userId, isActive: true },
      select: CARD_SELECT,
    });
    if (!profile) {
      throw new NotFoundException('Mentor not found');
    }

    const recentReviews = await this.prisma.mentoringReview.findMany({
      where: { targetId: userId, kind: 'COMPLETION' },
      select: {
        id: true,
        rating: true,
        comment: true,
        createdAt: true,
        author: { select: { id: true, fullName: true, avatarUrl: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 5,
    });

    return {
      ...this.card(profile, 'MENTOR'),
      responseHours: this.responseHours(profile),
      slots: await this.slots(userId),
      recentReviews,
    };
  }

  async recommended(
    viewerId: string,
    limit = 10,
    courseCode?: string,
    topic?: string,
  ) {
    const [affinity, viewer, exclusions, viewerCourses] = await Promise.all([
      this.personalization.affinityFor(viewerId),
      this.prisma.user.findUnique({
        where: { id: viewerId },
        select: { program: true },
      }),
      this.excludedMentorIds(viewerId),
      courseCode ? Promise.resolve([]) : this.viewerCourseCodes(viewerId),
    ]);

    // `topic` is free text from the caller, so it adds ad-hoc weight on top of
    // the stored profile rather than replacing it.
    const context = affinityWithTopic(affinity, topic);
    const where: Prisma.MentoringProfileWhereInput = {
      isActive: true,
      userId: { notIn: [viewerId, ...exclusions] },
    };

    // Same tag-aware window as the content feeds: interest-matched mentors are
    // never crowded out by newer profiles that share no tag.
    const tags = affinityKeys(context, CANDIDATE_TAG_LIMIT);
    const { rows: profiles } =
      await this.personalization.collectCandidates<Card>({
        total: await this.prisma.mentoringProfile.count({ where }),
        window: this.personalization.candidateWindow(),
        matched: (take) =>
          this.prisma.mentoringProfile.findMany({
            where: { AND: [where, { expertise: { hasSome: tags } }] },
            select: CARD_SELECT,
            orderBy: { createdAt: 'desc' },
            take,
          }),
        recent: (take, excludeIds) =>
          this.prisma.mentoringProfile.findMany({
            where: excludeIds.length
              ? { AND: [where, { id: { notIn: excludeIds } }] }
              : where,
            select: CARD_SELECT,
            orderBy: { createdAt: 'desc' },
            take,
          }),
        idOf: (row) => row.id,
      });

    const freeSlots = await this.freeSlotsFor(
      profiles.map((row) => row.userId),
    );

    return rankBy(profiles, (row) =>
      scoreMentor(this.signals(row, freeSlots.get(row.userId) ?? 0), {
        affinity: context,
        courseCode,
        courseCodes: viewerCourses,
        program: viewer?.program,
      }),
    )
      .slice(0, limit)
      .map((entry) => this.card(entry.item, 'MENTOR', entry.score));
  }

  // Owner of the mentor-side discovery pagination: the window contains rows the
  // viewer could interact with, ranked by the same scorer `/mentors/recommended`
  // uses. `total` is the real filtered count, not the window size.
  private async rankedMentorPage(
    where: Prisma.MentoringProfileWhereInput,
    affinity: AffinityMap,
    options: {
      page: number;
      limit: number;
      courseCode?: string | null;
      courseCodes?: string[];
      program?: string | null;
    },
  ) {
    const { page, limit, courseCode, courseCodes, program } = options;
    const tags = affinityKeys(affinity, CANDIDATE_TAG_LIMIT);

    const [total, rows] = await Promise.all([
      this.prisma.mentoringProfile.count({ where }),
      this.prisma.mentoringProfile.findMany({
        where: { AND: [where, { expertise: { hasSome: tags } }] },
        select: CARD_SELECT,
        orderBy: { createdAt: 'desc' },
        take: this.personalization.candidateWindow(),
      }),
    ]);

    const freeSlots = await this.freeSlotsFor(rows.map((row) => row.userId));
    const ranked = rankBy(rows, (row) =>
      scoreMentor(this.signals(row, freeSlots.get(row.userId) ?? 0), {
        affinity,
        courseCode,
        courseCodes,
        program,
      }),
    );

    const slice = ranked.slice((page - 1) * limit, page * limit);

    return {
      data: slice.map((entry) => this.card(entry.item, 'MENTOR', entry.score)),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        personalized: true,
        candidateWindow: rows.length,
        truncated: total > rows.length,
      },
    };
  }

  // The viewer's courses, inferred from what they author, bookmark or join: the
  // most frequent codes win. An explicit `courseCode` from the caller always
  // takes precedence over this.
  private async viewerCourseCodes(userId: string): Promise<string[]> {
    const take = INFERRED_COURSE_SAMPLE;
    const [discussions, resources, bookmarks, memberships] = await Promise.all([
      this.prisma.discussion.findMany({
        where: { authorId: userId, isHidden: false, courseCode: { not: null } },
        select: { courseCode: true },
        orderBy: { createdAt: 'desc' },
        take,
      }),
      this.prisma.resource.findMany({
        where: { uploaderId: userId, courseCode: { not: null } },
        select: { courseCode: true },
        orderBy: { createdAt: 'desc' },
        take,
      }),
      this.prisma.resourceBookmark.findMany({
        where: { userId, resource: { courseCode: { not: null } } },
        select: { resource: { select: { courseCode: true } } },
        orderBy: { createdAt: 'desc' },
        take,
      }),
      this.prisma.workspaceMember.findMany({
        where: { userId, workspace: { courseCode: { not: null } } },
        select: { workspace: { select: { courseCode: true } } },
        orderBy: { joinedAt: 'desc' },
        take,
      }),
    ]);

    const counts = new Map<string, number>();
    const add = (code: string | null | undefined) => {
      const key = code?.trim().toUpperCase();
      if (key) {
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    };
    discussions.forEach((row) => add(row.courseCode));
    resources.forEach((row) => add(row.courseCode));
    bookmarks.forEach((row) => add(row.resource.courseCode));
    memberships.forEach((row) => add(row.workspace.courseCode));

    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, INFERRED_COURSE_LIMIT)
      .map(([code]) => code);
  }

  // Mentors the viewer already asked for, or blocked in either direction.
  private async excludedMentorIds(userId: string): Promise<string[]> {
    const [requests, blocks] = await Promise.all([
      this.prisma.mentoringRequest.findMany({
        where: { menteeId: userId, status: { in: ['PENDING', 'ACCEPTED'] } },
        select: { mentorId: true },
      }),
      this.prisma.mentoringBlock.findMany({
        where: { OR: [{ userId }, { blockedUserId: userId }] },
        select: { userId: true, blockedUserId: true },
      }),
    ]);

    const ids = new Set(requests.map((row) => row.mentorId));
    for (const block of blocks) {
      ids.add(block.userId === userId ? block.blockedUserId : block.userId);
    }
    return [...ids];
  }

  private async envelope(userId: string) {
    const profile = await this.prisma.mentoringProfile.findUnique({
      where: { userId },
      include: PROFILE_INCLUDE,
    });
    if (!profile) {
      return { profile: null };
    }
    return {
      profile: {
        ...profile,
        responseHours: this.responseHours(profile),
        slots: await this.slots(userId),
      },
    };
  }

  private responseHours(profile: {
    responseCount: number;
    responseHoursTotal: number;
  }) {
    return profile.responseCount
      ? Math.round((profile.responseHoursTotal / profile.responseCount) * 10) /
          10
      : null;
  }

  private signals(row: Card, freeSlots: number) {
    return {
      expertise: row.expertise,
      courseCodes: row.courseCodes,
      program: row.user.program,
      ratingAvg: row.ratingAvg,
      ratingCount: row.ratingCount,
      freeSlots,
      responseHours: row.responseCount
        ? row.responseHoursTotal / row.responseCount
        : null,
    };
  }

  // `rawScore` is the ordering value; the API exposes it on the shared 0..1 scale.
  private card(row: Card, role: 'MENTOR', rawScore?: number) {
    return {
      id: row.id,
      userId: row.userId,
      expertise: row.expertise,
      description: row.description,
      availability: row.availability,
      level: row.level,
      courseCodes: row.courseCodes,
      maxMentees: row.maxMentees,
      isActive: row.isActive,
      ratingAvg: row.ratingAvg,
      ratingCount: row.ratingCount,
      sessionsHeld: row.sessionsHeld,
      completedMentorships: row.completedMentorships,
      responseHours: row.responseCount
        ? Math.round((row.responseHoursTotal / row.responseCount) * 10) / 10
        : null,
      mentor: row.user,
      role,
      ...(rawScore === undefined
        ? {}
        : {
            matchScore: mentorMatchScore(rawScore),
            matchLevel: mentorMatchLevel(rawScore),
          }),
    };
  }

  private async freeSlotsFor(mentorIds: string[]) {
    const active = await this.prisma.mentoringWorkspace.groupBy({
      by: ['mentorId'],
      where: { mentorId: { in: mentorIds }, status: 'ACTIVE' },
      _count: { _all: true },
    });
    const capacity = await this.prisma.mentoringProfile.findMany({
      where: { userId: { in: mentorIds } },
      select: { userId: true, maxMentees: true },
    });
    const limitByUser = new Map(
      capacity.map((row) => [row.userId, row.maxMentees]),
    );
    const usedByUser = new Map(
      active.map((row) => [row.mentorId, row._count._all]),
    );

    return new Map(
      mentorIds.map((id) => [
        id,
        Math.max(0, (limitByUser.get(id) ?? 0) - (usedByUser.get(id) ?? 0)),
      ]),
    );
  }

  private async discoveryWhere(
    query: DiscoverMentorsDto,
    viewerId?: string,
  ): Promise<Prisma.MentoringProfileWhereInput> {
    const where: Prisma.MentoringProfileWhereInput = {};

    if (query.activeOnly !== false) {
      where.isActive = true;
    }
    if (query.level) {
      where.level = query.level;
    }
    if (query.minRating) {
      where.ratingAvg = { gte: query.minRating };
    }
    if (query.course) {
      where.courseCodes = { has: query.course.toUpperCase() };
    }

    if (query.expertise) {
      const slug = normalizeTag(query.expertise);
      if (!slug) {
        throw new BadRequestException('Invalid expertise tag');
      }
      where.expertise = { has: slug };
    }

    const userFilter: Prisma.UserWhereInput = {};
    if (query.program) {
      userFilter.program = { contains: query.program, mode: 'insensitive' };
    }
    if (query.year) {
      userFilter.yearOfStudy = query.year;
    }
    // Slots belong to the user, so the availability filter goes through that relation.
    if (query.availableWeekday !== undefined) {
      userFilter.mentoringSlots = {
        some: {
          weekday: query.availableWeekday,
          ...(query.availableBefore
            ? { startTime: { lt: query.availableBefore } }
            : {}),
          ...(query.availableAfter
            ? { endTime: { gt: query.availableAfter } }
            : {}),
        },
      };
    }
    if (Object.keys(userFilter).length) {
      where.user = userFilter;
    }

    if (query.search) {
      const term = query.search;
      where.OR = [
        { description: { contains: term, mode: 'insensitive' } },
        { availability: { contains: term, mode: 'insensitive' } },
        { user: { fullName: { contains: term, mode: 'insensitive' } } },
        { user: { bio: { contains: term, mode: 'insensitive' } } },
      ];
    }

    const hidden = new Set<string>();
    if (viewerId) {
      hidden.add(viewerId);
      for (const id of await this.excludedMentorIds(viewerId)) {
        hidden.add(id);
      }
    }

    if (query.hasCapacity) {
      // Capacity is a count comparison Prisma cannot express in a filter, so it
      // runs over the mentors that already match the other filters.
      const candidates = await this.prisma.mentoringProfile.findMany({
        where:
          hidden.size > 0
            ? { ...where, userId: { notIn: [...hidden] } }
            : where,
        select: { userId: true, maxMentees: true },
      });
      const active = await this.prisma.mentoringWorkspace.groupBy({
        by: ['mentorId'],
        where: {
          mentorId: { in: candidates.map((row) => row.userId) },
          status: 'ACTIVE',
        },
        _count: { _all: true },
      });
      const used = new Map(
        active.map((row) => [row.mentorId, row._count._all]),
      );
      for (const row of candidates) {
        if ((used.get(row.userId) ?? 0) >= row.maxMentees) {
          hidden.add(row.userId);
        }
      }
    }

    if (hidden.size) {
      where.userId = { notIn: [...hidden] };
    }

    return where;
  }

  private async isBlockedPair(a: string, b: string) {
    const block = await this.prisma.mentoringBlock.findFirst({
      where: {
        OR: [
          { userId: a, blockedUserId: b },
          { userId: b, blockedUserId: a },
        ],
      },
      select: { id: true },
    });
    return !!block;
  }

  private requireExpertise(tags: string[]) {
    const normalized = normalizeContentTags(tags);
    if (!normalized.length) {
      throw new BadRequestException('At least one expertise tag is required');
    }
    return normalized;
  }

  private upperCodes(codes?: string[]) {
    return [
      ...new Set(
        (codes ?? []).map((code) => code.trim().toUpperCase()).filter(Boolean),
      ),
    ];
  }

  private validatedSlots(
    slots?: { weekday: number; startTime: string; endTime: string }[],
  ) {
    const list = slots ?? [];
    const seen = new Set<string>();

    return list.map((slot) => {
      if (minutesOf(slot.endTime) <= minutesOf(slot.startTime)) {
        throw new BadRequestException('Slot endTime must be after startTime');
      }
      const key = `${slot.weekday}-${slot.startTime}`;
      if (seen.has(key)) {
        throw new BadRequestException(
          'Duplicate slot for the same weekday and start time',
        );
      }
      seen.add(key);
      return slot;
    });
  }
}

export type { MentoringLevel };

// A free-text topic adds ad-hoc tags at full weight without discarding the
// viewer's stored affinity, so one search does not rewrite their profile.
function affinityWithTopic(affinity: AffinityMap, topic?: string): AffinityMap {
  if (!topic) {
    return affinity;
  }
  const merged = new Map(affinity);
  for (const tag of topic.split(/[\s,]+/).map(normalizeTag)) {
    if (tag && !merged.has(tag)) {
      merged.set(tag, 1);
    }
  }
  return merged;
}
