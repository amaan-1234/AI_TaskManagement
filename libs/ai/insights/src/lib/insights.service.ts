import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import { PrismaService } from '@org/shared/utils';
import { AuthUser } from '@org/shared/types';
import { withRetry } from '@org/shared/utils';

export interface Insight {
  type: 'anomaly' | 'trend' | 'suggestion';
  message: string;
  severity: 'info' | 'warning' | 'critical';
}

@Injectable()
export class InsightsService {
  private readonly logger = new Logger(InsightsService.name);
  private readonly openai: OpenAI;
  private readonly model: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {
    this.openai = new OpenAI({
      apiKey: config.getOrThrow('LLM_API_KEY'),
      baseURL: config.get('LLM_BASE_URL', 'http://localhost:11434/v1'),
    });
    this.model = config.get('LLM_MODEL', 'llama3.1');
  }

  async getInsights(user: AuthUser): Promise<Insight[]> {
    const ruleBasedInsights = await this.detectAnomalies(user);
    const llmInsights = await this.generateNarrativeInsights(ruleBasedInsights, user);
    return [...ruleBasedInsights, ...llmInsights];
  }

  async generateStandupReport(user: AuthUser): Promise<string> {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const tasks = await this.prisma.task.findMany({
      where: { orgId: user.orgId, updatedAt: { gte: since } },
      include: { assignee: true, activity: { orderBy: { createdAt: 'desc' }, take: 3 } },
    });

    if (tasks.length === 0) return 'No tasks were updated in the last 24 hours.';

    const grouped = {
      completed: tasks.filter((t) => t.status === 'DONE'),
      inProgress: tasks.filter((t) => t.status === 'IN_PROGRESS'),
      blocked: tasks.filter((t) => t.status === 'BLOCKED'),
    };

    const contextBlock = `
Completed (${grouped.completed.length}): ${grouped.completed.map((t) => t.title).join(', ') || 'None'}
In Progress (${grouped.inProgress.length}): ${grouped.inProgress.map((t) => t.title).join(', ') || 'None'}
Blocked (${grouped.blocked.length}): ${grouped.blocked.map((t) => t.title).join(', ') || 'None'}
    `.trim();

    const response = await withRetry(() => this.openai.chat.completions.create({
      model: this.model,
      max_tokens: 512,
      messages: [
        { role: 'system', content: 'Generate a concise daily standup report in markdown. Use bullet points. Max 200 words.' },
        { role: 'user', content: `Task updates for the last 24 hours:\n${contextBlock}` },
      ],
    }), { label: 'standup-report' });

    return response.choices[0]?.message?.content ?? '';
  }

  private async detectAnomalies(user: AuthUser): Promise<Insight[]> {
    const insights: Insight[] = [];

    const twoWeeksAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
    const stale = await this.prisma.task.count({
      where: { orgId: user.orgId, status: 'IN_PROGRESS', updatedAt: { lt: twoWeeksAgo } },
    });
    if (stale > 0) {
      insights.push({
        type: 'anomaly',
        message: `${stale} task${stale > 1 ? 's have' : ' has'} been "In Progress" for over 2 weeks.`,
        severity: 'warning',
      });
    }

    const now = new Date();
    const overdue = await this.prisma.task.count({
      where: {
        orgId: user.orgId,
        dueDate: { lt: now },
        status: { notIn: ['DONE'] },
      },
    });
    if (overdue > 0) {
      insights.push({
        type: 'anomaly',
        message: `${overdue} task${overdue > 1 ? 's are' : ' is'} overdue.`,
        severity: overdue > 5 ? 'critical' : 'warning',
      });
    }

    const blocked = await this.prisma.task.count({
      where: { orgId: user.orgId, status: 'BLOCKED' },
    });
    if (blocked > 0) {
      insights.push({
        type: 'anomaly',
        message: `${blocked} task${blocked > 1 ? 's are' : ' is'} currently blocked.`,
        severity: 'warning',
      });
    }

    return insights;
  }

  private async generateNarrativeInsights(ruleInsights: Insight[], user: AuthUser): Promise<Insight[]> {
    if (ruleInsights.length === 0) return [];

    try {
      const stats = ruleInsights.map((i) => i.message).join('\n');
      const response = await withRetry(() => this.openai.chat.completions.create({
        model: this.model,
        max_tokens: 200,
        messages: [
          { role: 'system', content: 'You are a productivity coach. Given task anomalies, give ONE actionable suggestion in 1-2 sentences.' },
          { role: 'user', content: stats },
        ],
      }), { label: 'narrative-insights' });

      const text = response.choices[0]?.message?.content ?? '';
      if (text) {
        return [{ type: 'suggestion', message: text, severity: 'info' }];
      }
    } catch (err) {
      this.logger.error('Insight narrative generation failed', err);
    }

    return [];
  }
}
