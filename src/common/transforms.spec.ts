import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import {
  ListDiscussionsDto,
  ListMentorsDto,
  ListUsersDto,
  ListWorkspacesDto,
  ModerateDto,
  ModerateMentorDto,
  ModerateWorkspaceDto,
  UpdateUserDto,
} from '../admin/dto/admin.dto';
import { ListNotificationsDto } from '../notifications/notifications.controller';

interface Case {
  name: string;
  dto: new () => object;
  key: string;
}

const CASES: Case[] = [
  {
    name: 'ListUsersDto.isEmailVerified',
    dto: ListUsersDto,
    key: 'isEmailVerified',
  },
  {
    name: 'UpdateUserDto.isEmailVerified',
    dto: UpdateUserDto,
    key: 'isEmailVerified',
  },
  {
    name: 'ListDiscussionsDto.isHidden',
    dto: ListDiscussionsDto,
    key: 'isHidden',
  },
  { name: 'ModerateDto.isHidden', dto: ModerateDto, key: 'isHidden' },
  { name: 'ListMentorsDto.isActive', dto: ListMentorsDto, key: 'isActive' },
  {
    name: 'ModerateMentorDto.isActive',
    dto: ModerateMentorDto,
    key: 'isActive',
  },
  {
    name: 'ListWorkspacesDto.isLocked',
    dto: ListWorkspacesDto,
    key: 'isLocked',
  },
  {
    name: 'ModerateWorkspaceDto.isLocked',
    dto: ModerateWorkspaceDto,
    key: 'isLocked',
  },
  {
    name: 'ListNotificationsDto.unreadOnly',
    dto: ListNotificationsDto,
    key: 'unreadOnly',
  },
];

function parse(dto: new () => object, key: string, value: unknown) {
  const instance: object = plainToInstance(dto, { [key]: value });
  return (instance as Record<string, unknown>)[key];
}

function invalidProperties(instance: object): string[] {
  return validateSync(instance, {
    whitelist: true,
    forbidNonWhitelisted: true,
  }).map((error) => error.property);
}

describe('boolean query/body transforms', () => {
  it.each(CASES)('$name parses the string "true" as true', ({ dto, key }) => {
    expect(parse(dto, key, 'true')).toBe(true);
  });

  it.each(CASES)('$name parses the string "false" as false', ({ dto, key }) => {
    expect(parse(dto, key, 'false')).toBe(false);
  });

  it.each(CASES)('$name accepts a real boolean', ({ dto, key }) => {
    expect(parse(dto, key, false)).toBe(false);
  });

  it.each(CASES)(
    '$name leaves a non-boolean string untouched so validation rejects it',
    ({ dto, key }) => {
      const instance = plainToInstance(dto, { [key]: 'yes' });
      expect(invalidProperties(instance)).toContain(key);
    },
  );
});
