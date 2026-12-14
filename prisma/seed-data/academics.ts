import { COURSES } from './people';

// One tag vocabulary shared by interests, resources, discussions and workspaces.
// Interests are stored `#web-dev`, content tags `web-dev` (src/common/tags.ts).
export const TAGS = [
  'web-dev',
  'mobile',
  'ai',
  'machine-learning',
  'data-science',
  'databases',
  'networking',
  'security',
  'devops',
  'ui-ux',
  'cloud',
  'algorithms',
  'software-engineering',
  'cybersecurity',
] as const;

export type Tag = (typeof TAGS)[number];

// Interest clusters: a student's two interests come from one cluster, so their
// personalized feed is coherent instead of a random pair.
export const INTEREST_CLUSTERS: readonly (readonly Tag[])[] = [
  ['web-dev', 'ui-ux'],
  ['web-dev', 'databases'],
  ['mobile', 'ui-ux'],
  ['mobile', 'software-engineering'],
  ['ai', 'machine-learning'],
  ['machine-learning', 'data-science'],
  ['data-science', 'databases'],
  ['databases', 'software-engineering'],
  ['networking', 'cloud'],
  ['networking', 'security'],
  ['security', 'cybersecurity'],
  ['cybersecurity', 'devops'],
  ['devops', 'cloud'],
  ['algorithms', 'software-engineering'],
];

export const RESOURCE_CATEGORIES = [
  'Lecture notes',
  'Past paper',
  'Tutorial',
  'Slides',
  'Lab manual',
] as const;

export const FILE_TYPES = ['pdf', 'txt', 'csv'] as const;
export type FileType = (typeof FILE_TYPES)[number];

export const DISCUSSION_CATEGORIES = [
  'Coursework',
  'Exam prep',
  'Assignments',
  'Projects',
  'Career',
  'General',
] as const;

export const PART_OF_STUDY = ['Semester 1', 'Semester 2', 'Semester 3'];

export const DISCUSSION_SORT_LABELS = ['Newest', 'Top', 'Unanswered'];

export const MENTOR_LEVELS = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'] as const;

export const AVAILABILITY = [
  'Weekday evenings after 8pm',
  'Weekends, Saturday mornings',
  'Tuesday and Thursday afternoons',
  'Flexible, mostly evenings',
  'Mondays and Wednesdays before class',
  'Online only, Saturday nights',
  'Weekends and public holidays',
];

export const SEMESTER_BY_YEAR: Record<number, string> = {
  1: 'Part 1',
  2: 'Part 2',
  3: 'Part 3',
  4: 'Part 4',
};

export const courseFor = (index: number) => COURSES[index % COURSES.length];
