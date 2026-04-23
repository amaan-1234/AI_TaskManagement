import { Module } from '@nestjs/common';
import { ReportsController } from './reports.controller';
import { InsightsModule } from '@org/ai/insights';

@Module({
  imports: [InsightsModule],
  controllers: [ReportsController],
})
export class ReportsModule {}
