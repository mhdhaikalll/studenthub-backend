import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { WorkspaceRole, WorkspaceVisibility } from '@prisma/client';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreateWorkspaceDto {
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  name!: string;

  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  description!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(20)
  courseCode?: string;

  @IsOptional()
  @IsIn(Object.values(WorkspaceVisibility))
  visibility?: WorkspaceVisibility;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  tags?: string[];
}

export class UpdateWorkspaceDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  description?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(20)
  courseCode?: string;

  @IsOptional()
  @IsIn(Object.values(WorkspaceVisibility))
  visibility?: WorkspaceVisibility;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  tags?: string[];
}

export class ListWorkspacesDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  search?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(20)
  courseCode?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(40)
  tag?: string;

  @IsOptional()
  @IsIn(Object.values(WorkspaceVisibility))
  visibility?: WorkspaceVisibility;

  @IsOptional()
  @IsIn(['all', 'member', 'owned'])
  scope?: 'all' | 'member' | 'owned';

  @IsOptional()
  @IsIn(['relevance', 'recent', 'active'])
  sort?: 'relevance' | 'recent' | 'active';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class AddMemberDto {
  @IsString()
  @MinLength(1)
  userId!: string;
}

export class UpdateMemberDto {
  @IsIn([WorkspaceRole.ADMIN, WorkspaceRole.MEMBER])
  role!: WorkspaceRole;
}

export class TransferOwnershipDto {
  @IsString()
  @MinLength(1)
  userId!: string;
}

export class ListMessagesDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  cursor?: string;

  @IsOptional()
  @IsIn(['asc', 'desc'])
  order?: 'asc' | 'desc';
}

export class SendMessageDto {
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  content!: string;
}

export class ListActivityDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
