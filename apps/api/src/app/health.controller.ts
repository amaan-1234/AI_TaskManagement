import { Controller, Get } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { ConfigService } from '@nestjs/config';
import { Public } from '@org/api/auth';
import { PrismaService } from '@org/shared/utils';
import OpenAI from 'openai';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  private readonly embeddingClient: OpenAI;
  private readonly llmClient: OpenAI;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {
    this.embeddingClient = new OpenAI({
      apiKey: config.getOrThrow('EMBEDDING_API_KEY'),
      baseURL: config.get('EMBEDDING_BASE_URL', 'http://localhost:11434/v1'),
    });
    this.llmClient = new OpenAI({
      apiKey: config.getOrThrow('LLM_API_KEY'),
      baseURL: config.get('LLM_BASE_URL', 'http://localhost:11434/v1'),
    });
  }

  @Public()
  @Get()
  @ApiOperation({ summary: 'Deep health check — DB, embeddings, LLM, vector index' })
  async check() {
    const checks = await Promise.allSettled([
      this.checkDatabase(),
      this.checkVectorIndex(),
      this.checkEmbeddingModel(),
      this.checkLlm(),
    ]);

    const [db, vector, embedding, llm] = checks.map(r =>
      r.status === 'fulfilled' ? r.value : { ok: false, latencyMs: 0, error: (r.reason as Error).message },
    );

    const allOk = [db, vector, embedding, llm].every((c: any) => c.ok);

    return {
      status: allOk ? 'healthy' : 'degraded',
      timestamp: new Date().toISOString(),
      checks: { db, vector, embedding, llm },
    };
  }

  private async checkDatabase() {
    const start = Date.now();
    await this.prisma.$queryRaw`SELECT 1`;
    return { ok: true, latencyMs: Date.now() - start };
  }

  private async checkVectorIndex() {
    const start = Date.now();
    const result = await this.prisma.$queryRaw<Array<{ count: bigint }>>`
      SELECT COUNT(*) AS count FROM task_embeddings
    `;
    const count = Number((result[0] as any).count);
    return { ok: true, latencyMs: Date.now() - start, indexedTasks: count };
  }

  private async checkEmbeddingModel() {
    const start = Date.now();
    const model = this.config.get('EMBEDDING_MODEL', 'nomic-embed-text');
    await this.embeddingClient.embeddings.create({ model, input: 'health check' });
    return { ok: true, latencyMs: Date.now() - start, model };
  }

  private async checkLlm() {
    const start = Date.now();
    const model = this.config.get('LLM_MODEL', 'llama3.2');
    const res = await this.llmClient.chat.completions.create({
      model,
      max_tokens: 5,
      messages: [{ role: 'user', content: 'ping' }],
    });
    return { ok: !!res.choices[0]?.message, latencyMs: Date.now() - start, model };
  }
}
