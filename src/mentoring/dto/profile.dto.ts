import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { MentoringLevel } from '@prisma/client';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const toBool = ({ value }: { value: unknown }) => {
  if (value === 'true' || value === true) return true;
  if (value === 'false' || value === false) return false;
  return value;
};

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export class SlotDto {
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(6)
  weekday!: number;

  @Matches(TIME, { message: 'startTime must be HH:mm' })
  startTime!: string;

  @Matches(TIME, { message: 'endTime must be HH:mm' })
  endTime!: string;
}

export class CreateProfileDto {
  @IsArray()
  @ArrayMaxSize(5)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  expertise!: string[];

  @Transform(trim)
  @IsString()
  @MinLength(10)
  @MaxLength(1000)
  description!: string;

  @Transform(trim)
  @IsString()
  @MaxLength(200)
  availability!: string;

  @IsIn(Object.values(MentoringLevel))
  level!: MentoringLevel;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(20, { each: true })
  courseCodes?: string[];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(3)
  maxMentees?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => SlotDto)
  slots?: SlotDto[];
}

export class UpdateProfileDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  expertise?: string[];

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(10)
  @MaxLength(1000)
  description?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  availability?: string;

  @IsOptional()
  @IsIn(Object.values(MentoringLevel))
  level?: MentoringLevel;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(20, { each: true })
  courseCodes?: string[];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(3)
  maxMentees?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  // Omitting leaves slots untouched; [] clears them.
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => SlotDto)
  slots?: SlotDto[];
}

export class AvailabilityQueryDto {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to?: string;
}

export class DiscoverMentorsDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  program?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(6)
  year?: number;

  @IsOptional()
  @IsIn(Object.values(MentoringLevel))
  level?: MentoringLevel;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  expertise?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  course?: string;

  @IsOptional()
  @Type(() => Number)
  @Min(1)
  @Max(5)
  minRating?: number;

  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  activeOnly?: boolean;

  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  hasCapacity?: boolean;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(6)
  availableWeekday?: number;

  @IsOptional()
  @Matches(TIME)
  availableAfter?: string;

  @IsOptional()
  @Matches(TIME)
  availableBefore?: string;

  @IsOptional()
  @IsIn(['relevance', 'recent', 'rating', 'experienced'])
  sort?: 'relevance' | 'recent' | 'rating' | 'experienced';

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

export class RecommendMentorsDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  courseCode?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  topic?: string;
}
