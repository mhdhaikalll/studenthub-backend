import { INestApplication } from '@nestjs/common';
import type { Server } from 'http';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { MAX_FILE_SIZE, UPLOAD_LIMITS } from './file-validation';

jest.mock('@nestjs/passport', () => ({
  AuthGuard: () =>
    class {
      canActivate() {
        return true;
      }
    },
}));

import { ResourcesController } from './resources.controller';
import { ResourcesService } from './resources.service';

describe('upload size limits', () => {
  it('derives the multer limits from MAX_FILE_SIZE', () => {
    expect(UPLOAD_LIMITS).toEqual({
      fileSize: MAX_FILE_SIZE,
      files: 1,
      fields: 20,
      parts: 25,
    });
  });
});

describe('POST /resources upload limits', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ResourcesController],
      providers: [
        {
          provide: ResourcesService,
          useValue: { upload: jest.fn().mockResolvedValue({ id: 'r1' }) },
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('accepts a file under the limit', async () => {
    const response = await request(app.getHttpServer() as Server)
      .post('/resources')
      .field('title', 'Small file')
      .field('category', 'NOTES')
      .attach('file', Buffer.alloc(1024, 0x61), {
        filename: 'small.pdf',
        contentType: 'application/pdf',
      });

    expect(response.status).toBe(201);
  });

  it('rejects a file over MAX_FILE_SIZE with 413 rather than buffering it', async () => {
    const response = await request(app.getHttpServer() as Server)
      .post('/resources')
      .field('title', 'Big file')
      .field('category', 'NOTES')
      .attach('file', Buffer.alloc(MAX_FILE_SIZE + 1024, 0x61), {
        filename: 'big.pdf',
        contentType: 'application/pdf',
      });

    expect(response.status).toBe(413);
  });
});
