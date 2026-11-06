import { LocalDisk, S3Disk } from '@nestjs/storage';
import { createStorageDisk } from './storage-disk.factory';

describe('createStorageDisk', () => {
  const original = { ...process.env };

  afterEach(() => {
    process.env = { ...original };
  });

  it('uses the local disk by default', () => {
    delete process.env.STORAGE_DRIVER;
    expect(createStorageDisk()).toBeInstanceOf(LocalDisk);
  });

  it('uses S3 for R2', () => {
    process.env.STORAGE_DRIVER = 'r2';
    process.env.R2_BUCKET = 'studenthub';
    process.env.R2_ENDPOINT = 'https://account.r2.cloudflarestorage.com';
    process.env.R2_ACCESS_KEY_ID = 'key';
    process.env.R2_SECRET_ACCESS_KEY = 'secret';
    expect(createStorageDisk()).toBeInstanceOf(S3Disk);
  });

  it('refuses R2 without credentials instead of writing nowhere', () => {
    process.env.STORAGE_DRIVER = 'r2';
    process.env.R2_BUCKET = 'studenthub';
    delete process.env.R2_ACCESS_KEY_ID;
    delete process.env.R2_SECRET_ACCESS_KEY;
    expect(() => createStorageDisk()).toThrow(/credentials/);
  });
});
