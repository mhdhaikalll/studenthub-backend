import { Module } from '@nestjs/common';
import { LocalStorageDriver } from './local-storage.driver';
import { R2StorageDriver } from './r2-storage.driver';
import { STORAGE_DRIVER } from './storage.types';

@Module({
  providers: [
    {
      provide: STORAGE_DRIVER,
      // Local disk until R2 credentials exist; the resource module only sees StorageDriver.
      useFactory: () =>
        process.env.STORAGE_DRIVER === 'r2'
          ? new R2StorageDriver()
          : new LocalStorageDriver(),
    },
  ],
  exports: [STORAGE_DRIVER],
})
export class StorageModule {}
