import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsInt,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const lower = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

export class RegisterDto {
  @ApiProperty({
    example: 'ali@student.uitm.edu.my',
    description: 'Normalized to lowercase and trimmed.',
  })
  @Transform(lower)
  @IsEmail()
  email!: string;

  @ApiProperty({ example: 'Sup3rSecret!', minLength: 8, maxLength: 72 })
  @IsString()
  @MinLength(8)
  @MaxLength(72)
  password!: string;

  @ApiProperty({ example: 'Ali bin Ahmad', minLength: 1, maxLength: 120 })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  fullName!: string;

  @ApiProperty({
    example: '2023123456',
    description: 'Unique student ID.',
    minLength: 1,
    maxLength: 30,
  })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  studentId!: string;

  @ApiProperty({ example: 'Bachelor of Computer Science', maxLength: 120 })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  program!: string;

  @ApiProperty({
    example: 2,
    description: 'Current year of study.',
    minimum: 1,
    maximum: 10,
  })
  @IsInt()
  @Min(1)
  @Max(10)
  yearOfStudy!: number;
}

export class LoginDto {
  @ApiProperty({ example: 'ali@student.uitm.edu.my' })
  @Transform(lower)
  @IsEmail()
  email!: string;

  @ApiProperty({ example: 'Sup3rSecret!' })
  @IsString()
  @MinLength(1)
  password!: string;
}

export class VerifyEmailDto {
  @ApiProperty({
    example: '9f2c1c0d8a1b4e5f9a7c3d2e1f0a9b8c',
    description: 'Single-use verification token from the email link.',
  })
  @IsString()
  @MinLength(1)
  token!: string;
}

export class ForgotPasswordDto {
  @ApiProperty({ example: 'ali@student.uitm.edu.my' })
  @Transform(lower)
  @IsEmail()
  email!: string;
}

export class ResendVerificationDto {
  @ApiProperty({ example: 'ali@student.uitm.edu.my' })
  @Transform(lower)
  @IsEmail()
  email!: string;
}

export class ResetPasswordDto {
  @ApiProperty({ example: '9f2c1c0d8a1b4e5f9a7c3d2e1f0a9b8c' })
  @IsString()
  @MinLength(1)
  token!: string;

  @ApiProperty({ example: 'N3wSup3rSecret!', minLength: 8, maxLength: 72 })
  @IsString()
  @MinLength(8)
  @MaxLength(72)
  password!: string;
}
