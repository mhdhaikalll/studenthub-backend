import { Module } from '@nestjs/common';
import { StorageModule as NestStorageModule } from '@nestjs/storage';
import { storageModuleOptions } from './storage-disk.factory';

// The default disk is injectable as StorageDisk, which is what every caller uses.
@Module({
  imports: [
    NestStorageModule.forRootAsync({ useFactory: storageModuleOptions }),
  ],
  exports: [NestStorageModule],
})
export class StorageModule {}
