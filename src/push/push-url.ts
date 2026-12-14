import { NotificationType } from '@prisma/client';

export const PUSH_FALLBACK_URL = '/notifications';

/**
 * Where tapping a system notification lands. Mirrors `destinationFor()` in
 * frontend-v3 `src/lib/notifications-api.ts`; keep the two in step.
 *
 * Rows that link nowhere in-app (SYSTEM, DIRECT_MESSAGE, no reference) open the
 * notification centre, so a tap always lands on the row it came from.
 *
 * REPORT is ambiguous from the type alone: filing notifies admins (who have a
 * queue to open) and resolving notifies the reporter (who has none). The filing
 * producer passes its own `url`, so here REPORT falls back.
 */
export function pushUrlFor(
  type: NotificationType,
  referenceId?: string | null,
): string {
  if (!referenceId) {
    return PUSH_FALLBACK_URL;
  }
  const ref = encodeURIComponent(referenceId);

  switch (type) {
    case NotificationType.DISCUSSION_COMMENT:
      return `/discussions/${ref}`;
    case NotificationType.MENTORING_REQUEST:
    case NotificationType.MENTORING_DECISION:
    case NotificationType.MENTORING_SUGGESTION:
      return `/mentoring/requests/${ref}`;
    case NotificationType.MENTORING_SESSION:
    case NotificationType.MENTORING_CLOSED:
    case NotificationType.MENTORING_BADGE:
      return '/mentoring/spaces';
    case NotificationType.MENTORING_REPORT:
      return '/mentoring/safety';
    case NotificationType.WORKSPACE_INVITATION:
    case NotificationType.WORKSPACE_ACTIVITY:
      return `/workspaces/${ref}`;
    case NotificationType.PLANNER_REMINDER:
      return `/planner/tasks/${ref}`;
    case NotificationType.BADGE:
      return '/profile?tab=badges';
    default:
      return PUSH_FALLBACK_URL;
  }
}
