import { NotificationType } from '@prisma/client';

// Email is a scarce channel: Gmail's free tier caps recipients per day, and every
// extra mail trains users to ignore the inbox. Only types the user must act on
// are allowlisted. Engagement types (badges, suggestions, discussion comments)
// and high-volume types (workspace activity) stay in-app.
export const EMAIL_NOTIFICATION_TYPES: ReadonlySet<NotificationType> = new Set([
  NotificationType.MENTORING_REQUEST,
  NotificationType.MENTORING_DECISION,
  NotificationType.MENTORING_SESSION,
  NotificationType.MENTORING_CLOSED,
  NotificationType.MENTORING_REPORT,
  NotificationType.REPORT,
  NotificationType.WORKSPACE_INVITATION,
]);

export function shouldEmail(type: NotificationType): boolean {
  return EMAIL_NOTIFICATION_TYPES.has(type);
}
