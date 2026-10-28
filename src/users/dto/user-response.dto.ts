import { ApiProperty } from '@nestjs/swagger';

export class PublicProfileDto {
  @ApiProperty({ example: '3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b' })
  id!: string;

  @ApiProperty({ example: 'Ali bin Ahmad' })
  fullName!: string;

  @ApiProperty({ example: '2023123456' })
  studentId!: string;

  @ApiProperty({ example: 'Bachelor of Computer Science' })
  program!: string;

  @ApiProperty({ example: 2 })
  yearOfStudy!: number;

  @ApiProperty({ example: null, nullable: true })
  bio!: string | null;

  @ApiProperty({ example: null, nullable: true })
  avatarUrl!: string | null;

  @ApiProperty({ type: [String], example: ['#webdev'] })
  interest!: string[];

  @ApiProperty({ example: '2026-01-14T08:00:00.000Z', format: 'date-time' })
  createdAt!: string;
}

export class MeDto extends PublicProfileDto {
  @ApiProperty({ example: 'ali@student.uitm.edu.my' })
  email!: string;

  @ApiProperty({ enum: ['STUDENT', 'ADMIN'], example: 'STUDENT' })
  role!: string;

  @ApiProperty({ example: false })
  isEmailVerified!: boolean;

  @ApiProperty({
    example: 5,
    description: 'Point balance. Uploads earn points, downloads cost 1 each.',
  })
  points!: number;

  @ApiProperty({ example: '2026-01-14T08:00:00.000Z', format: 'date-time' })
  updatedAt!: string;
}
