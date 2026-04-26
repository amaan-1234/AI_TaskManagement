import { Module } from '@nestjs/common';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';
import { RagModule } from '@org/ai/rag';
import { IntentsModule } from '@org/ai/intents';
import { InsightsModule } from '@org/ai/insights';
import { TasksModule } from '@org/api/tasks';

@Module({
  imports: [RagModule, IntentsModule, InsightsModule, TasksModule],
  controllers: [ChatController],
  providers: [ChatService],
})
export class ChatModule {}
