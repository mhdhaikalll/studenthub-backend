import { ApiProperty } from '@nestjs/swagger';
import { PaginationMetaDto } from '../../common/swagger/pagination.dto';

export class NotificationDto {
  @ApiProperty({ example: '9a8b7c6d-5e4f-3a2b-1c0d-9e8f7a6b5c4d' })
  id!: string;

  @ApiProperty({ example: '3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b' })
  userId!: string;

  @ApiProperty({
    enum: [
      'DISCUSSION_COMMENT',
      'MENTORING_REQUEST',
      'MENTORING_DECISION',
      'MENTORING_SESSION',
      'MENTORING_CLOSED',
      'MENTORING_BADGE',
      'MENTORING_SUGGESTION',
      'MENTORING_REPORT',
      'WORKSPACE_INVITATION',
      'WORKSPACE_ACTIVITY',
      'DIRECT_MESSAGE',
      'PLANNER_REMINDER',
      'SYSTEM',
    ],
    example: 'DISCUSSION_COMMENT',
  })
  type!: string;

  @ApiProperty({ example: 'New comment on your discussion' })
  title!: string;

  @ApiProperty({
    example: 'Someone commented on "How do I structure a NestJS monorepo?"',
  })
  message!: string;

  @ApiProperty({
    example: '9a8b7c6d-5e4f-3a2b-1c0d-9e8f7a6b5c4d',
    nullable: true,
  })
  referenceId!: string | null;

  @ApiProperty({ example: false })
  isRead!: boolean;

  @ApiProperty({ example: '2026-01-14T08:00:00.000Z', format: 'date-time' })
  createdAt!: string;
}

export class NotificationListDto {
  @ApiProperty({ type: [NotificationDto] })
  data!: NotificationDto[];

  @ApiProperty({ type: PaginationMetaDto })
  meta!: PaginationMetaDto;
}
