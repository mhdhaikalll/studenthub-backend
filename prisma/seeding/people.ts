import { createRng, Rng } from './random';
import {
  CHINESE_FAMILY,
  CHINESE_GIVEN,
  CAMPUSES,
  COURSES,
  INDIAN_FAMILY,
  INDIAN_GIVEN,
  MALAY_FAMILY,
  MALAY_FEMALE,
  MALAY_MALE,
  ORANG_ASLI_FAMILY,
  ORANG_ASLI_GIVEN,
  PROGRAMS,
  STATES,
} from '../seed-data/people';
import {
  INTEREST_CLUSTERS,
  SEMESTER_BY_YEAR,
  Tag,
} from '../seed-data/academics';

export interface Person {
  email: string;
  fullName: string;
  studentId: string;
  program: string;
  yearOfStudy: number;
  campus: string;
  state: string;
  bio: string;
  avatarSeed: string;
  interests: string[];
  courseCode: string;
}

type Ethnicity = 'malay' | 'chinese' | 'indian' | 'orang-asli';

// UiTM intake is majority Malay, so weight the pool toward the largest group.
const ETHNICITY_WEIGHTS = [
  { value: 'malay' as Ethnicity, weight: 6 },
  { value: 'chinese' as Ethnicity, weight: 2 },
  { value: 'indian' as Ethnicity, weight: 2 },
  { value: 'orang-asli' as Ethnicity, weight: 1 },
];

interface NameParts {
  given: string;
  family: string;
  display: string;
  binary: boolean;
}

function nameParts(rng: Rng): NameParts {
  const ethnicity = rng.weighted(ETHNICITY_WEIGHTS);
  switch (ethnicity) {
    case 'malay': {
      const binary = rng.chance(0.6);
      if (binary) {
        const female = rng.chance(0.55);
        const given = female ? rng.pick(MALAY_FEMALE) : rng.pick(MALAY_MALE);
        const family = rng.pick(MALAY_FAMILY);
        return {
          given,
          family,
          display: `${given} ${female ? 'binti' : 'bin'} ${family}`,
          binary: true,
        };
      }
      const given = rng.chance(0.55)
        ? rng.pick(MALAY_FEMALE)
        : rng.pick(MALAY_MALE);
      const family = rng.pick(MALAY_FAMILY);
      return {
        given,
        family,
        display: `${given} ${family}`,
        binary: false,
      };
    }
    case 'chinese': {
      const family = rng.pick(CHINESE_FAMILY);
      const given = rng.pick(CHINESE_GIVEN);
      return {
        given: family,
        family: given,
        display: `${family} ${given}`,
        binary: false,
      };
    }
    case 'indian': {
      const given = rng.pick(INDIAN_GIVEN);
      const family = rng.pick(INDIAN_FAMILY);
      return {
        given,
        family: family.replace(/^(a\/[l|p] )/, ''),
        display: `${given} ${family}`,
        binary: false,
      };
    }
    default: {
      const given = rng.pick(ORANG_ASLI_GIVEN);
      const family = rng.pick(ORANG_ASLI_FAMILY);
      return { given, family, display: `${given} ${family}`, binary: false };
    }
  }
}

// ASCII local part so every address is a valid, unique `@student.uitm.edu.my`
// address: `nur-faizah.mohd-noor47@student.uitm.edu.my`.
function localPart(parts: NameParts, serial: number): string {
  const slug = (value: string) =>
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  return `${slug(parts.given)}.${slug(parts.family)}${serial}`;
}

const BIO_TEMPLATES = [
  'Part {year} student at {campus}. Currently focusing on {primary} and {secondary}.',
  'Interested in {primary} and {secondary}. Often found in the library or the lab after class.',
  '{year} student from {state}, studying {programShort}. Keen on {primary} and {secondary}.',
  'Looking for study partners for {primary}. Also learning more about {secondary} this semester.',
  'From {state}. I enjoy building small side projects with {primary} and reading about {secondary}.',
  'Third year at {campus}. Hoping to specialise in {primary} after graduation.',
  'Happy to help with {primary}. Reach out if you want to form a revision group.',
  'Taking {course}. Most active in the {secondary} discussions on StudentHub.',
];

const programShort = (program: string) =>
  program.replace('Bachelor of ', '').replace(' (Hons.)', '');

export interface PersonFactory {
  next(): Person;
  all(count: number): Person[];
}

export function createPersonFactory(rng: Rng): PersonFactory {
  const usedEmails = new Set<string>();
  const usedStudentIds = new Set<string>();

  const next = (): Person => {
    const parts = nameParts(rng);
    const year = rng.int(1, 4);
    const program = rng.pick(PROGRAMS);
    const campus = rng.pick(CAMPUSES);
    const state = rng.pick(STATES);
    const cluster = rng.pick(INTEREST_CLUSTERS);
    const interests = [...new Set<Tag>(cluster)];
    const course = rng.pick(COURSES);

    let email = '';
    let studentId = '';
    for (let serial = 1; ; serial += 1) {
      const candidateEmail = `${localPart(parts, serial)}@student.uitm.edu.my`;
      if (usedEmails.has(candidateEmail)) {
        continue;
      }
      email = candidateEmail;
      break;
    }
    for (;;) {
      const candidateId = `${rng.int(2021, 2024)}${rng.int(100_000, 999_999)}`;
      if (usedStudentIds.has(candidateId)) {
        continue;
      }
      studentId = candidateId;
      break;
    }
    usedStudentIds.add(studentId);
    usedEmails.add(email);

    const bio = rng
      .pick(BIO_TEMPLATES)
      .replace('{year}', String(year))
      .replace('{campus}', campus)
      .replace('{state}', state)
      .replace('{programShort}', programShort(program))
      .replace('{course}', course.name)
      .replace('{primary}', interests[0])
      .replace('{secondary}', interests[1] ?? interests[0]);

    return {
      email,
      fullName: parts.display,
      studentId,
      program,
      yearOfStudy: year,
      campus,
      state,
      bio,
      avatarSeed: email.split('@')[0],
      interests: interests.map((tag) => `#${tag}`),
      courseCode: course.code,
    };
  };

  return { next, all: (count: number) => Array.from({ length: count }, next) };
}

export const semesterLabel = (year: number): string =>
  SEMESTER_BY_YEAR[year] ?? `Part ${year}`;

export const createPersonFactoryForSeed = (seed?: number): PersonFactory =>
  createPersonFactory(seed === undefined ? createRng() : createRng(seed));

export { createRng };
