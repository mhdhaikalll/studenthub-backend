export const WORKSPACE_TEMPLATES = [
  {
    name: 'CSC584 Software Engineering Study Group',
    tag: 'software-engineering',
    description:
      'Weekly review of the lectures, past papers and the group project milestones.',
  },
  {
    name: 'Web Development Circle',
    tag: 'web-dev',
    description:
      'Front-end and back-end practitioners sharing tools, articles and code reviews.',
  },
  {
    name: 'Mobile Apps Lab',
    tag: 'mobile',
    description:
      'Android and Flutter help desk. Post your build errors and we will debug together.',
  },
  {
    name: 'AI and ML Reading Group',
    tag: 'machine-learning',
    description: 'One paper a week, short presentations, and open discussion.',
  },
  {
    name: 'Data Science Practicum',
    tag: 'data-science',
    description:
      'Datasets, notebooks and competition practice for the data modules.',
  },
  {
    name: 'SQL Clinic',
    tag: 'databases',
    description: 'Bring your slow queries and normalisation doubts.',
  },
  {
    name: 'Networks and Cloud Club',
    tag: 'networking',
    description:
      'Subnetting drills, packet captures and cloud certification prep.',
  },
  {
    name: 'Security Guild',
    tag: 'security',
    description:
      'CTF practice, OWASP notes and responsible disclosure discussion.',
  },
  {
    name: 'DevOps Hands-on',
    tag: 'devops',
    description: 'Docker, CI pipelines and deployment war stories.',
  },
  {
    name: 'UI/UX Critique',
    tag: 'ui-ux',
    description: 'Share screenshots, get honest design feedback.',
  },
  {
    name: 'Algorithms Revision Room',
    tag: 'algorithms',
    description: 'Weekly problem sets and Big-O tricks before finals.',
  },
  {
    name: 'Cloud Certification Prep',
    tag: 'cloud',
    description:
      'Study plan and shared notes for the AWS and Azure associates.',
  },
  {
    name: 'Cybersecurity Fundamentals',
    tag: 'cybersecurity',
    description: 'Incident response, forensics labs and quiz nights.',
  },
  {
    name: 'Final Year Project Group',
    tag: 'software-engineering',
    description: 'Proposal drafts, supervisors and progress check-ins.',
  },
  {
    name: 'Internship Hunters',
    tag: 'career',
    description: 'Resume swaps, interview prep and internship leads.',
  },
] as const;

export const WORKSPACE_ACTIVITY_TEMPLATES = {
  WORKSPACE_UPDATED: [
    { fields: ['description'] },
    { fields: ['tags'] },
    { fields: ['visibility'] },
  ],
  ROLE_CHANGED: [{ role: 'ADMIN' }, { role: 'MEMBER' }],
};

export const WORKSPACE_MESSAGES: readonly string[] = [
  'Hello everyone, welcome to the group.',
  'I have uploaded the past paper, check the pinned message.',
  'Are we meeting in the library tonight?',
  'Yes, level 3, near the discussion rooms.',
  'Can someone explain question 4 from the tutorial?',
  'It is the same method as the example in week 5.',
  'Thanks, that makes sense now.',
  'Reminder that the assignment is due on Friday.',
  'Anyone completed the lab already?',
  'I am halfway through, the setup took me a while.',
  'Sharing my report template if anyone finds it useful.',
  'Does the lecturer accept late submissions?',
  'Only with a valid reason and an email beforehand.',
  'Great session today, thanks all.',
  'Next review on Saturday morning.',
  'I will bring printed notes.',
  'Who is in for the mock exam this weekend?',
  'Count me in.',
  'What time does the lab close?',
  'Usually around 6pm on weekdays.',
  'I posted my notes in the resources section.',
  'This is much clearer than the slides, thank you.',
  'Can we split the presentation slides by topic?',
  'Sure, I will take the introduction.',
  'Is anyone free for a quick call?',
  'Five minutes, send the link.',
  'The server is up if anyone wants to test.',
  'Getting a 502 error from the server.',
  'Restart the service, the env file was not loaded.',
  'It works now, thanks.',
  'Good job everyone, we nailed the demo.',
  'See you all next week.',
];

export const DM_STARTERS: readonly string[] = [
  'Hi, are you joining the study group tonight?',
  'Hey, do you still have the notes from last week?',
  'Can you send me the link to the past paper?',
  'Are you free to review my report draft?',
  'Thanks for helping out in the lab earlier.',
  'Quick question about the group project.',
];

export const DM_REPLIES: readonly string[] = [
  'Yes, I will be there at 8.',
  'Sure, sending it now.',
  'I think it is in the pinned message.',
  'Any time after class works for me.',
  'No problem at all.',
  'Let me check and get back to you.',
  'Sounds good, thanks!',
  'I have the same doubt, let us ask the lecturer.',
];

export const REPORT_DETAILS: Record<string, readonly string[]> = {
  INAPPROPRIATE_CONTENT: [
    'The thread contains language that is not appropriate for an academic forum.',
    'This post includes offensive comments towards another student.',
  ],
  SPAM: [
    'Repeated links advertising external services unrelated to the course.',
    'The same uploaded file keeps reappearing with promotional text.',
  ],
  PLAGIARISM: [
    'Large sections of this resource appear copied from a paid textbook without attribution.',
    'The discussion body looks copied from a published article.',
  ],
  ABUSE: [
    'The user repeatedly dismisses questions with insulting replies.',
    'Personal attacks against a classmate in the workspace chat.',
  ],
  HARASSMENT: [
    'Targeted insults in direct messages and in the discussion thread.',
  ],
  NO_SHOW: [
    'The mentoring session was never attended and the mentor did not respond.',
  ],
  OTHER: [
    'Content seems to be for a different course entirely.',
    'The workspace description does not match what is posted inside.',
  ],
};
