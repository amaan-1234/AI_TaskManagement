import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller';
import { InsightsModule } from '@org/ai/insights';

@Module({
  imports: [InsightsModule],
  controllers: [AdminController],
})
export class AdminModule {}
