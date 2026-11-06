import {
  StorageModuleOptions,
  LocalDisk,
  S3Disk,
  StorageDisk,
} from '@nestjs/storage';

// Disk choice from configuration: R2 in production, local disk otherwise, so dev
// needs no bucket credentials.
export function createStorageDisk(): StorageDisk {
  if (process.env.STORAGE_DRIVER !== 'r2') {
    return new LocalDisk({ root: process.env.UPLOAD_DIR ?? 'upload' });
  }
  return new S3Disk({
    bucket: process.env.R2_BUCKET ?? '',
    region: 'auto',
    endpoint: process.env.R2_ENDPOINT,
    credentials: {
      accessKeyId: process.env.R2_ACCESS_KEY_ID ?? '',
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY ?? '',
    },
  });
}

// See mailModuleOptions(): a `forRootAsync` factory resolves only what it is
// handed through `imports`, so it reads the environment instead of injecting.
export function storageModuleOptions(): StorageModuleOptions {
  return { disks: { default: createStorageDisk() }, default: 'default' };
}
