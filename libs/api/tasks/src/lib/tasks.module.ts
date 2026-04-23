import { Module } from '@nestjs/common';
import { TasksService } from './tasks.service';
import { TasksController } from './tasks.controller';
import { InsightsModule } from '@org/ai/insights';
import { EmbeddingsModule } from '@org/ai/embeddings';

@Module({
  imports: [InsightsModule, EmbeddingsModule],
  controllers: [TasksController],
  providers: [TasksService],
  exports: [TasksService],
})
export class TasksModule {}
