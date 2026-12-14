import { NotificationType } from '@prisma/client';
import {
  EMAIL_NOTIFICATION_TYPES,
  shouldEmail,
} from './notification-email.policy';

const IN_APP_ONLY: NotificationType[] = [
  NotificationType.DISCUSSION_COMMENT,
  NotificationType.WORKSPACE_ACTIVITY,
  NotificationType.MENTORING_BADGE,
  NotificationType.BADGE,
  NotificationType.MENTORING_SUGGESTION,
  NotificationType.DIRECT_MESSAGE,
  NotificationType.PLANNER_REMINDER,
  NotificationType.SYSTEM,
];

describe('email notification policy', () => {
  it.each([...EMAIL_NOTIFICATION_TYPES])('emails %s', (type) => {
    expect(shouldEmail(type)).toBe(true);
  });

  it.each(IN_APP_ONLY)('keeps %s in-app only', (type) => {
    expect(shouldEmail(type)).toBe(false);
  });

  // A new enum member must be a deliberate decision, not silently ignored.
  it('accounts for every notification type', () => {
    const decided = new Set([...EMAIL_NOTIFICATION_TYPES, ...IN_APP_ONLY]);
    expect(decided.size).toBe(Object.keys(NotificationType).length);
  });
});
