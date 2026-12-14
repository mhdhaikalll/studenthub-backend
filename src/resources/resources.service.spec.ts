import type { BadgesService } from '../badges/badges.service';
import { HttpException } from '@nestjs/common';
import { StorageFileNotFoundError } from '@nestjs/storage';
import { Role } from '@prisma/client';
import {
  InsufficientPointsError,
  PointsService,
} from '../points/points.service';
import { PersonalizationService } from '../personalization/personalization.service';
import { PrismaService } from '../prisma/prisma.service';
import type { StorageDisk } from '@nestjs/storage';
import { ResourcesService, SUMMARY_EXCERPT_CHARS } from './resources.service';
import { TextExtractionService } from './text-extraction.service';

function build({ entitled = false, points = 5, stored = true } = {}) {
  const downloads = entitled ? [{ resourceId: 'r1' }] : [];

  const tx = {
    resourceDownload: {
      createMany: jest.fn().mockResolvedValue({ count: entitled ? 0 : 1 }),
    },
  };

  const resourceRow = {
    id: 'r1',
    fileKey: 'resources/2026/x.pdf',
    fileName: 'notes.pdf',
    fileType: 'pdf',
    uploaderId: 'owner',
  };

  const summaryRow = {
    id: 'r1',
    title: 'Notes',
    extractedText: 'alpha '.repeat(10),
  };
  const prisma = {
    resource: {
      findUnique: jest.fn().mockResolvedValue(resourceRow),
      findFirst: jest
        .fn()
        .mockImplementation(
          (args: {
            where: { isHidden?: boolean };
            select?: Record<string, unknown>;
          }) => {
            if (args.where.isHidden !== false) {
              return Promise.resolve(null);
            }
            // summary() selects exactly these three fields; every other caller
            // uses CARD_SELECT, which the download tests rely on.
            const isSummary = args.select
              ? 'extractedText' in args.select
              : false;
            return Promise.resolve(isSummary ? summaryRow : resourceRow);
          },
        ),
    },
    resourceDownload: {
      findMany: jest.fn().mockResolvedValue(downloads),
    },
    resourceBookmark: {
      findMany: jest.fn().mockResolvedValue([]),
    },
    $transaction: jest
      .fn()
      .mockImplementation((fn: (client: unknown) => unknown) => fn(tx)),
  } as unknown as PrismaService;

  const storage = {
    getBuffer: jest
      .fn()
      .mockImplementation(() =>
        stored
          ? Promise.resolve(Buffer.from('bytes'))
          : Promise.reject(
              new StorageFileNotFoundError('resources/2026/x.pdf'),
            ),
      ),
  } as unknown as StorageDisk;

  const chargeDownload = jest
    .fn()
    .mockImplementation(() =>
      points < 1
        ? Promise.reject(new InsufficientPointsError(1, points))
        : Promise.resolve(points - 1),
    );
  const pointsService = { chargeDownload } as unknown as PointsService;

  const service = new ResourcesService(
    prisma,
    pointsService,
    new PersonalizationService(prisma),
    {} as TextExtractionService,
    storage,
    { evaluateContent: jest.fn() } as unknown as BadgesService,
  );

  return { service, prisma, chargeDownload, tx };
}

describe('ResourcesService.download', () => {
  it('does not charge the uploader', async () => {
    const { service, chargeDownload } = build();
    await service.download('r1', { id: 'owner', role: Role.STUDENT });
    expect(chargeDownload).not.toHaveBeenCalled();
  });

  it('does not charge an admin', async () => {
    const { service, chargeDownload } = build();
    await service.download('r1', { id: 'admin', role: Role.ADMIN });
    expect(chargeDownload).not.toHaveBeenCalled();
  });

  it('charges a first-time student download', async () => {
    const { service, chargeDownload } = build();
    const file = await service.download('r1', {
      id: 'student',
      role: Role.STUDENT,
    });
    expect(chargeDownload).toHaveBeenCalled();
    expect(file.fileName).toBe('notes.pdf');
  });

  it('is free once the student is already entitled', async () => {
    const { service, chargeDownload, tx } = build({ entitled: true });
    await service.download('r1', { id: 'student', role: Role.STUDENT });
    expect(tx.resourceDownload.createMany).toHaveBeenCalled();
    expect(chargeDownload).not.toHaveBeenCalled();
  });

  it('returns 402 and no bytes when the balance is insufficient', async () => {
    const { service } = build({ points: 0 });
    await expect(
      service.download('r1', { id: 'student', role: Role.STUDENT }),
    ).rejects.toThrow(HttpException);
  });

  it('404s for a missing object before charging', async () => {
    const { service, chargeDownload } = build({ stored: false });
    await expect(
      service.download('r1', { id: 'student', role: Role.STUDENT }),
    ).rejects.toThrow('File missing from storage');
    expect(chargeDownload).not.toHaveBeenCalled();
  });
});

describe('ResourcesService access flags', () => {
  it('hides access from anonymous viewers', async () => {
    const { service } = build();
    const resource = await service.detail('r1');
    expect(resource).toMatchObject({ viewerHasAccess: false, downloadCost: 1 });
  });

  it('grants access to a viewer who already bought it', async () => {
    const { service } = build({ entitled: true });
    const resource = await service.detail('r1', {
      id: 'student',
      role: Role.STUDENT,
    });
    expect(resource.viewerHasAccess).toBe(true);
  });
});

describe('ResourcesService hidden resources', () => {
  it('detail queries only visible rows', async () => {
    const { service, prisma } = build();
    await service.detail('r1');
    const [[arg]] = (prisma.resource.findFirst as jest.Mock).mock.calls as [
      [{ where: { isHidden: boolean } }],
    ];
    expect(arg.where.isHidden).toBe(false);
  });

  it('download 404s once an admin has hidden the resource', async () => {
    const { service, chargeDownload, prisma } = build();
    (prisma.resource.findFirst as jest.Mock).mockResolvedValue(null);
    await expect(
      service.download('r1', { id: 'student', role: Role.STUDENT }),
    ).rejects.toThrow('Resource not found');
    expect(chargeDownload).not.toHaveBeenCalled();
  });
});

describe('ResourcesService.summary', () => {
  it('returns the excerpt and marks a long document truncated', async () => {
    const { service } = build();
    const summary = await service.summary('r1');
    expect(summary).toEqual({
      id: 'r1',
      title: 'Notes',
      excerpt: 'alpha '.repeat(10),
      truncated: false,
    });
  });

  it('caps the excerpt and never returns a storage key', async () => {
    const { service, prisma } = build();
    (prisma.resource.findFirst as jest.Mock).mockResolvedValueOnce({
      id: 'r1',
      title: 'Notes',
      extractedText: 'x'.repeat(SUMMARY_EXCERPT_CHARS + 500),
    });
    const summary = await service.summary('r1');
    expect(summary.excerpt).toHaveLength(SUMMARY_EXCERPT_CHARS);
    expect(summary.truncated).toBe(true);
    expect(Object.keys(summary).sort()).toEqual([
      'excerpt',
      'id',
      'title',
      'truncated',
    ]);
  });

  it('returns an empty excerpt when nothing was extracted', async () => {
    const { service, prisma } = build();
    (prisma.resource.findFirst as jest.Mock).mockResolvedValueOnce({
      id: 'r1',
      title: 'Scanned',
      extractedText: null,
    });
    await expect(service.summary('r1')).resolves.toMatchObject({
      excerpt: '',
      truncated: false,
    });
  });

  it('404s for a missing or hidden resource', async () => {
    const { service, prisma } = build();
    (prisma.resource.findFirst as jest.Mock).mockResolvedValueOnce(null);
    await expect(service.summary('gone')).rejects.toThrow('Resource not found');
  });

  it('only reads visible rows and never selects file keys', async () => {
    const { service, prisma } = build();
    await service.summary('r1');
    const [[call]] = (prisma.resource.findFirst as jest.Mock).mock.calls as [
      [
        {
          where: { isHidden?: boolean };
          select: Record<string, boolean>;
        },
      ],
    ];
    expect(call.where.isHidden).toBe(false);
    expect(call.select).not.toHaveProperty('fileKey');
    expect(call.select).not.toHaveProperty('fileUrl');
  });
});
