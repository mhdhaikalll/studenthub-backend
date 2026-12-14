import { BadgesModule } from '../badges/badges.module';
import { Module } from '@nestjs/common';
import { PersonalizationModule } from '../personalization/personalization.module';
import { StorageModule } from '../storage/storage.module';
import { ResourcesController } from './resources.controller';
import { ResourcesService } from './resources.service';
import { TextExtractionService } from './text-extraction.service';

@Module({
  imports: [BadgesModule, StorageModule, PersonalizationModule],
  controllers: [ResourcesController],
  providers: [ResourcesService, TextExtractionService],
  exports: [ResourcesService],
})
export class ResourcesModule {}
