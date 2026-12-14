import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Role } from '@prisma/client';
import { toBool } from '../../common/transforms';

export class ListUsersDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @IsOptional()
  @IsIn(Object.values(Role))
  role?: Role;

  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  isEmailVerified?: boolean;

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

// Only fields the doc allows an admin to change are exposed here.
export class UpdateUserDto {
  @IsOptional()
  @IsIn(Object.values(Role))
  role?: Role;

  // No approval column exists in db.md, so approval is expressed as verified email.
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  isEmailVerified?: boolean;
}

export const DELETE_MODES = ['soft', 'hard'] as const;
export type DeleteMode = (typeof DELETE_MODES)[number];

export class DeleteUserDto {
  // soft: anonymise and lock the account, keep its content.
  // hard: remove the row and everything that cascades from it.
  @IsOptional()
  @IsIn(DELETE_MODES)
  mode?: DeleteMode;
}

export class ListDiscussionsDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  isHidden?: boolean;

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

export class ListResourcesAdminDto {
  // Matches title, file name or course code.
  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  isHidden?: boolean;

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

export class ModerateDto {
  @Transform(toBool)
  @IsBoolean()
  isHidden!: boolean;
}

export class ListMentorsDto {
  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  isActive?: boolean;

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

export class ModerateMentorDto {
  @IsString()
  @MinLength(1)
  userId!: string;

  @Transform(toBool)
  @IsBoolean()
  isActive!: boolean;
}

export class ListWorkspacesDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  isLocked?: boolean;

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

export class ModerateWorkspaceDto {
  @IsString()
  @MinLength(1)
  id!: string;

  @Transform(toBool)
  @IsBoolean()
  isLocked!: boolean;
}
