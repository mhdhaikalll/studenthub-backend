import { ApiProperty } from '@nestjs/swagger';
import { PaginationMetaDto } from '../../common/swagger/pagination.dto';

export class PlannerTaskDto {
  @ApiProperty({ example: '9a8b7c6d-5e4f-3a2b-1c0d-9e8f7a6b5c4d' })
  id!: string;

  @ApiProperty({
    enum: ['TASK', 'MENTORING_SESSION'],
    description:
      '`TASK` rows are editable here. `MENTORING_SESSION` rows are read-only projections of a session owned by the mentoring module.',
  })
  sourceType!: string;

  @ApiProperty({
    example: null,
    nullable: true,
    description: 'The owning workspace id for a session, `null` for a task.',
  })
  sourceId!: string | null;

  @ApiProperty({ example: 'Finish CSC584 lab report' })
  title!: string;

  @ApiProperty({ example: 'Include the ERD.', nullable: true })
  description!: string | null;

  @ApiProperty({
    example: '2026-11-13',
    nullable: true,
    description:
      'Deadline day in Asia/Kuala_Lumpur (`YYYY-MM-DD`). For a session this is its start day.',
  })
  dueDate!: string | null;

  @ApiProperty({
    enum: ['LOW', 'MEDIUM', 'HIGH'],
    nullable: true,
    description: '`null` for derived sessions, which have no priority.',
  })
  priority!: string | null;

  @ApiProperty({
    example: 'TODO',
    description:
      'A TaskStatus for tasks; for sessions, a human label such as `Scheduled`.',
  })
  status!: string;

  @ApiProperty({ example: null, nullable: true, format: 'date-time' })
  completedAt!: string | null;

  @ApiProperty({
    example: 2,
    nullable: true,
    description: 'Whole days from today until the deadline; negative if past.',
  })
  daysUntilDue!: number | null;

  @ApiProperty({ example: false })
  isOverdue!: boolean;

  @ApiProperty({
    example: true,
    description:
      'False for sessions: PATCH and DELETE would 404, so the UI must not offer them.',
  })
  editable!: boolean;

  @ApiProperty({
    example: null,
    nullable: true,
    description: 'Deep link to the owning module for a derived row.',
  })
  link!: string | null;
}

export class PlannerListDto {
  @ApiProperty({ type: [PlannerTaskDto] })
  data!: PlannerTaskDto[];

  @ApiProperty({ type: PaginationMetaDto })
  meta!: PaginationMetaDto;
}

export class AgendaMetaDto {
  @ApiProperty({ example: '2026-11-01' })
  from!: string;

  @ApiProperty({ example: '2026-11-30' })
  to!: string;

  @ApiProperty({ example: 7, description: 'Total items after merging.' })
  total!: number;

  @ApiProperty({
    example: false,
    description:
      'True when the range held more than the 200-item cap, so `data` is a prefix.',
  })
  truncated!: boolean;
}

export class AgendaDto {
  @ApiProperty({ type: [PlannerTaskDto] })
  data!: PlannerTaskDto[];

  @ApiProperty({ type: AgendaMetaDto })
  meta!: AgendaMetaDto;
}
