import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { normalizeInterests } from '../common/tags';
import { PrismaService } from '../prisma/prisma.service';
import { UpdateProfileDto } from './dto/update-profile.dto';

// Separate selects, so a new private column cannot leak into the public profile.
const PUBLIC_SELECT = {
  id: true,
  fullName: true,
  studentId: true,
  program: true,
  yearOfStudy: true,
  bio: true,
  avatarUrl: true,
  interest: true,
  createdAt: true,
} satisfies Prisma.UserSelect;

const PRIVATE_SELECT = {
  ...PUBLIC_SELECT,
  email: true,
  role: true,
  isEmailVerified: true,
  points: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async me(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: PRIVATE_SELECT,
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return user;
  }

  async publicProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: PUBLIC_SELECT,
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return user;
  }

  async updateMe(userId: string, dto: UpdateProfileDto) {
    const data: Prisma.UserUpdateInput = {
      ...dto,
      // Omitting interest leaves the stored list untouched; [] clears it.
      ...(dto.interest ? { interest: normalizeInterests(dto.interest) } : {}),
    };

    try {
      return await this.prisma.user.update({
        where: { id: userId },
        data,
        select: PRIVATE_SELECT,
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2025'
      ) {
        throw new NotFoundException('User not found');
      }
      throw error;
    }
  }
}
