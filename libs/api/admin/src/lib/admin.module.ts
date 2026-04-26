import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AdminController } from './admin.controller';
import { InsightsModule } from '@org/ai/insights';

@Module({
  imports: [InsightsModule, ConfigModule],
  controllers: [AdminController],
})
export class AdminModule {}
