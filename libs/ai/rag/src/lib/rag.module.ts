import { Module } from '@nestjs/common';
import { RagService } from './rag.service';
import { KnowledgeIngestionService } from './knowledge-ingestion.service';
import { EmbeddingsModule } from '@org/ai/embeddings';
import { GuardrailsModule } from '@org/ai/guardrails';

@Module({
  imports: [EmbeddingsModule, GuardrailsModule],
  providers: [RagService, KnowledgeIngestionService],
  exports: [RagService, KnowledgeIngestionService],
})
export class RagModule {}
