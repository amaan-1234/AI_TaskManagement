import { Module } from '@nestjs/common';
import { InsightsService } from './insights.service';
import { AutoTaggingService } from './auto-tagging.service';

@Module({
  providers: [InsightsService, AutoTaggingService],
  exports: [InsightsService, AutoTaggingService],
})
export class InsightsModule {}
