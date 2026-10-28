import { Module } from '@nestjs/common';
import { DiscussionsModule } from '../discussions/discussions.module';
import { MentoringModule } from '../mentoring/mentoring.module';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';

@Module({
  imports: [DiscussionsModule, MentoringModule],
  controllers: [AdminController],
  providers: [AdminService],
})
export class AdminModule {}
