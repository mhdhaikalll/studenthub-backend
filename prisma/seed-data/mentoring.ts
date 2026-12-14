export const MENTOR_BIOS: readonly string[] = [
  'Final year student who has tutored this module for three semesters. I focus on the practical parts: environment setup, debugging and the assignment rubric.',
  'I enjoy explaining hard concepts with small examples. Bring your questions and we will break the problem down together.',
  'Tutor for the intro courses. I can help with study plans, past papers and exam technique.',
  'I have finished the capstone project and can advise on scoping, documentation and the presentation.',
  'Happy to review code and explain why something works, not just what to paste.',
  'I run a weekly revision session and know the common mistakes from past semesters.',
  'Mentor for students who are newer to programming. No question is too basic.',
  'Strong on theory. If the lecture notes lost you, I can rebuild the topic from first principles.',
  'I have completed three internships in this field and can talk through interview prep as well as coursework.',
  'Patient with beginners and rusty returners. We will go at your pace.',
  'I like to work through real problems rather than slides. Expect to write code during our sessions.',
  'I have tutored over twenty students. My goal is to make you independent by the end.',
];

export const GOAL_TEMPLATES = [
  { title: 'Complete the tutorial set', target: 6 },
  { title: 'Revise every past paper', target: 4 },
  { title: 'Finish the group project milestone', target: 3 },
  { title: 'Understand SQL joins properly', target: 3 },
  { title: 'Set up the development environment', target: 2 },
  { title: 'Prepare for the final assessment', target: 5 },
  { title: 'Read the recommended chapter', target: 5 },
  { title: 'Complete a mock exam', target: 2 },
  { title: 'Build a working prototype', target: 4 },
  { title: 'Write the literature review section', target: 3 },
] as const;

export const SESSION_TITLES = [
  'Week 3 review',
  'Debugging session',
  'Past paper walkthrough',
  'Mock interview practice',
  'Project scoping',
  'Environment setup',
  'Concept deep dive',
  'Exam strategy',
  'Code review',
  'Final revision',
];

export const SESSION_LOCATIONS_ONLINE = [
  'Google Meet',
  'Microsoft Teams',
  'Discord voice channel',
];

export const SESSION_LOCATIONS_IN_PERSON = [
  'UiTM Shah Alam Library, level 3',
  'Faculty discussion room 2',
  'Student centre cafe',
];

export const REVIEW_COMMENTS_MENTOR = [
  'Very clear explanations and always prepared. Would recommend.',
  'Helped me pass the midterm. Patient and knowledgeable.',
  'Great sessions, I finally understand the topic.',
  'Responsive and organised. The notes shared were useful.',
  'Kept me on track during a stressful semester.',
  'Excellent mentor, went out of his way to help.',
];

export const REVIEW_COMMENTS_MENTEE = [
  'Punctual and came prepared with questions.',
  'Committed learner who put in the work between sessions.',
  'Great progress over the semester.',
  'Engaged and receptive to feedback.',
  'One of the easiest students to mentor.',
];

export const DECLINE_REASONS = [
  'At capacity for this semester, sorry.',
  'This time slot does not fit my schedule right now.',
  'Please try again next semester.',
];

export const SESSION_NOTES = [
  'Covered the core concept and worked two examples.',
  'Revised the past paper and discussed common pitfalls.',
  'Set up the environment and ran the first program.',
  'Went through the project milestone checklist.',
  'Agreed the plan for the next two weeks.',
];
