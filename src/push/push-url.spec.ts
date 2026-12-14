import { NotificationType } from '@prisma/client';
import { pushUrlFor } from './push-url';

describe('pushUrlFor', () => {
  it.each<[NotificationType, string]>([
    [NotificationType.DISCUSSION_COMMENT, '/discussions/r1'],
    [NotificationType.MENTORING_REQUEST, '/mentoring/requests/r1'],
    [NotificationType.MENTORING_DECISION, '/mentoring/requests/r1'],
    [NotificationType.MENTORING_SUGGESTION, '/mentoring/requests/r1'],
    [NotificationType.MENTORING_SESSION, '/mentoring/spaces'],
    [NotificationType.MENTORING_CLOSED, '/mentoring/spaces'],
    [NotificationType.MENTORING_BADGE, '/mentoring/spaces'],
    [NotificationType.BADGE, '/profile?tab=badges'],
    [NotificationType.MENTORING_REPORT, '/mentoring/safety'],
    [NotificationType.WORKSPACE_INVITATION, '/workspaces/r1'],
    [NotificationType.WORKSPACE_ACTIVITY, '/workspaces/r1'],
    [NotificationType.PLANNER_REMINDER, '/planner/tasks/r1'],
    [NotificationType.REPORT, '/notifications'],
    [NotificationType.DIRECT_MESSAGE, '/notifications'],
    [NotificationType.SYSTEM, '/notifications'],
  ])('%s opens %s', (type, url) => {
    expect(pushUrlFor(type, 'r1')).toBe(url);
  });

  it('opens the notification centre when there is no reference', () => {
    expect(pushUrlFor(NotificationType.DISCUSSION_COMMENT, null)).toBe(
      '/notifications',
    );
    expect(pushUrlFor(NotificationType.PLANNER_REMINDER)).toBe(
      '/notifications',
    );
  });

  it('encodes the reference so it cannot change the path', () => {
    expect(pushUrlFor(NotificationType.DISCUSSION_COMMENT, '../admin')).toBe(
      '/discussions/..%2Fadmin',
    );
  });
});
