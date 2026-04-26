import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import * as fs from 'fs';
import * as path from 'path';
import { PrismaService, withRetry } from '@org/shared/utils';

export interface TagSuggestions {
  category: string;
  priority: string;
  tags: string[];
  effortEstimate: string;
  confidence: number;
}

export interface AcceptTagSuggestionsInput {
  suggestedCategory?: string;
  suggestedPriority?: string;
  suggestedTags?: string[];
  acceptedCategory?: string;
  acceptedPriority?: string;
  acceptedTags?: string[];
  wasAccepted: boolean;
}

@Injectable()
export class AutoTaggingService {
  private readonly logger = new Logger(AutoTaggingService.name);
  private readonly openai: OpenAI;
  private readonly model: string;
  private readonly systemPrompt: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {
    this.openai = new OpenAI({
      apiKey: config.getOrThrow('LLM_API_KEY'),
      baseURL: config.get('LLM_BASE_URL', 'http://localhost:11434/v1'),
    });
    this.model = config.get('LLM_MODEL', 'llama3.1');
    this.systemPrompt = this.loadSystemPrompt();
  }

  private loadSystemPrompt(): string {
    try {
      const p = path.join(process.cwd(), 'prompts', 'auto-tag-system.txt');
      return fs.readFileSync(p, 'utf-8').trim();
    } catch {
      return `You are a task categorization assistant. Respond ONLY with valid JSON matching this schema:
{"category": string, "priority": "CRITICAL"|"HIGH"|"MEDIUM"|"LOW", "tags": string[], "effortEstimate": "Small"|"Medium"|"Large", "confidence": number}`;
    }
  }

  async suggest(title: string, description: string | undefined, orgId: string): Promise<TagSuggestions | null> {
    if (this.config.get('FEATURE_AUTO_TAGGING', 'true') !== 'true') return null;

    try {
      const examples = await this.getFewShotExamples(orgId);
      const prompt = this.buildPrompt(title, description, examples);

      const response = await withRetry(() => this.openai.chat.completions.create({
        model: this.model,
        max_tokens: 256,
        messages: [
          { role: 'system', content: this.systemPrompt },
          { role: 'user', content: prompt },
        ],
      }), { label: 'auto-tagging' });

      const text = response.choices[0]?.message?.content ?? '';
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      if (!jsonMatch) return null;

      const parsed = JSON.parse(jsonMatch[0]) as TagSuggestions;
      return parsed;
    } catch (err) {
      this.logger.error('Auto-tagging failed', err);
      return null;
    }
  }

  async suggestForTask(taskId: string): Promise<TagSuggestions | null> {
    const task = await this.prisma.task.findUnique({
      where: { id: taskId },
      select: { title: true, description: true, orgId: true },
    });
    if (!task) return null;
    return this.suggest(task.title, task.description ?? undefined, task.orgId);
  }

  async recordFeedback(taskId: string, userId: string, dto: AcceptTagSuggestionsInput) {
    await this.prisma.aiTaggingFeedback.create({
      data: {
        taskId,
        userId,
        suggestedCategory: dto.suggestedCategory,
        suggestedPriority: dto.suggestedPriority,
        suggestedTags: dto.suggestedTags ?? [],
        acceptedCategory: dto.acceptedCategory,
        acceptedPriority: dto.acceptedPriority,
        acceptedTags: dto.acceptedTags ?? [],
        wasAccepted: dto.wasAccepted,
      },
    });
  }

  async getAccuracyMetrics(orgId: string) {
    const feedbacks = await this.prisma.aiTaggingFeedback.findMany({
      where: { task: { orgId } },
    });

    const total = feedbacks.length;
    if (total === 0) return { total: 0, acceptanceRate: 0 };

    const accepted = feedbacks.filter((f) => f.wasAccepted).length;
    return {
      total,
      accepted,
      acceptanceRate: Math.round((accepted / total) * 100),
    };
  }

  private async getFewShotExamples(orgId: string) {
    return this.prisma.task.findMany({
      where: {
        orgId,
        category: { not: null },
        NOT: { tags: { isEmpty: true } },
      },
      select: { title: true, description: true, category: true, priority: true, tags: true, effortEstimate: true },
      orderBy: { createdAt: 'desc' },
      take: 5,
    });
  }

  private buildPrompt(
    title: string,
    description: string | undefined,
    examples: Array<{ title: string; description: string | null; category: string | null; priority: string; tags: string[]; effortEstimate: string | null }>,
  ): string {
    const exampleBlock = examples.length
      ? `Examples from this org:\n${examples
          .map(
            (e) =>
              `Input: "${e.title}${e.description ? ': ' + e.description : ''}"\nOutput: ${JSON.stringify({ category: e.category, priority: e.priority, tags: e.tags, effortEstimate: e.effortEstimate, confidence: 0.9 })}`,
          )
          .join('\n\n')}\n\n`
      : '';

    return `${exampleBlock}Now classify this task:
Title: ${title}${description ? `\nDescription: ${description}` : ''}

Return JSON only.`;
  }
}
