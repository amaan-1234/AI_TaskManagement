import { Module } from '@nestjs/common';
import { RagService } from './rag.service';
import { EmbeddingsModule } from '@org/ai/embeddings';
import { GuardrailsModule } from '@org/ai/guardrails';

@Module({
  imports: [EmbeddingsModule, GuardrailsModule],
  providers: [RagService],
  exports: [RagService],
})
export class RagModule {}
