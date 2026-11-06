import { LocalDisk, S3Disk } from '@nestjs/storage';
import {
  createStorageDisk,
  storageModuleOptions,
} from './storage-disk.factory';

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

describe('storageModuleOptions', () => {
  // A factory that took constructor parameters would compile and then fail at
  // boot with UnknownDependenciesException; zero arity proves it injects nothing.
  it('is injectable-free so forRootAsync can call it directly', () => {
    expect(storageModuleOptions.length).toBe(0);
  });

  it('names the disk default so StorageDisk resolves to it', () => {
    delete process.env.STORAGE_DRIVER;
    const options = storageModuleOptions();
    expect(options.default).toBe('default');
    expect(options.disks?.default).toBeInstanceOf(LocalDisk);
  });
});
