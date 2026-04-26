import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import OpenAI from 'openai';
import { Prisma, Role } from '@prisma/client';
import { PrismaService, getDescendantOrgIds, withRetry, MailService } from '@org/shared/utils';
import { AuthUser } from '@org/shared/types';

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
    private readonly mail: MailService,
  ) {
    this.openai = new OpenAI({
      apiKey: config.getOrThrow('LLM_API_KEY'),
      baseURL: config.get('LLM_BASE_URL', 'http://localhost:11434/v1'),
    });
    this.model = config.get('LLM_MODEL', 'llama3.1');
  }

  /** Runs at 9 AM every weekday — generates and stores standup reports for all user/org memberships. */
  @Cron(CronExpression.MONDAY_TO_FRIDAY_AT_9AM)
  async scheduledStandupReport() {
    this.logger.log('Running scheduled standup report generation');
    try {
      const memberships = await this.prisma.orgMembership.findMany({
        select: {
          role: true,
          orgId: true,
          user: { select: { id: true, email: true, name: true } },
          org:  { select: { name: true } },
        },
        take: 500,
      });

      for (const m of memberships) {
        try {
          const authUser: AuthUser = {
            id: m.user.id,
            email: m.user.email,
            name: m.user.name,
            orgId: m.orgId,
            orgName: m.org.name,
            role: m.role as Role,
          };

          const report = await this.generateStandupReport(authUser);
          if (report && report !== 'No task activity in the last 24 hours.') {
            await this.prisma.standupReport.create({
              data: { userId: m.user.id, orgId: m.orgId, content: report },
            });
            // Send email — non-fatal; MailService handles its own errors
            await this.mail.sendStandupReport(m.user.email, m.user.name, m.org.name, report);
          }
        } catch (err) {
          this.logger.error(`Standup generation failed for user ${m.user.id}`, err);
        }
      }
    } catch (err) {
      this.logger.error('Scheduled standup job failed', err);
    }
  }

  async getInsights(user: AuthUser): Promise<Insight[]> {
    const ruleBasedInsights = await this.detectAnomalies(user);
    const llmInsights = await this.generateNarrativeInsights(ruleBasedInsights, user);
    return [...ruleBasedInsights, ...llmInsights];
  }

  async generateStandupReport(user: AuthUser): Promise<string> {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const visibilityWhere = await this.buildVisibilityWhere(user);

    // Use activity logs as the trigger so only real status/content changes surface.
    const tasks = await this.prisma.task.findMany({
      where: {
        ...visibilityWhere,
        activity: {
          some: {
            action: { in: ['STATUS_CHANGED', 'CREATED', 'UPDATED'] },
            createdAt: { gte: since },
          },
        },
      },
      include: { assignee: true, activity: { orderBy: { createdAt: 'desc' }, take: 3 } },
    });

    if (tasks.length === 0) return 'No task activity in the last 24 hours.';

    const grouped = {
      completed: tasks.filter((t) => t.status === 'DONE'),
      inProgress: tasks.filter((t) => t.status === 'IN_PROGRESS'),
      inReview: tasks.filter((t) => t.status === 'IN_REVIEW'),
      blocked: tasks.filter((t) => t.status === 'BLOCKED'),
      todo: tasks.filter((t) => t.status === 'TODO'),
    };

    const fmt = (items: typeof tasks) => items.map((t) => t.title).join(', ') || 'None';
    const contextBlock = [
      `Completed (${grouped.completed.length}): ${fmt(grouped.completed)}`,
      `In Progress (${grouped.inProgress.length}): ${fmt(grouped.inProgress)}`,
      `In Review (${grouped.inReview.length}): ${fmt(grouped.inReview)}`,
      `Blocked (${grouped.blocked.length}): ${fmt(grouped.blocked)}`,
      `To Do (${grouped.todo.length}): ${fmt(grouped.todo)}`,
    ].join('\n');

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
    const base = await this.buildVisibilityWhere(user);
    const now = new Date();
    const twoWeeksAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
    const oneWeekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    // Stale: IN_PROGRESS tasks that have not had a STATUS_CHANGED activity in 2+ weeks.
    const stale = await this.prisma.task.count({
      where: {
        ...base,
        status: 'IN_PROGRESS',
        activity: {
          none: { action: 'STATUS_CHANGED', createdAt: { gte: twoWeeksAgo } },
        },
      },
    });
    if (stale > 0) {
      insights.push({
        type: 'anomaly',
        message: `${stale} task${stale > 1 ? 's have' : ' has'} been "In Progress" for over 2 weeks without a status change.`,
        severity: 'warning',
      });
    }

    const overdue = await this.prisma.task.count({
      where: { ...base, dueDate: { lt: now }, status: { notIn: ['DONE'] } },
    });
    if (overdue > 0) {
      insights.push({
        type: 'anomaly',
        message: `${overdue} task${overdue > 1 ? 's are' : ' is'} overdue.`,
        severity: overdue > 5 ? 'critical' : 'warning',
      });
    }

    const blocked = await this.prisma.task.count({
      where: { ...base, status: 'BLOCKED' },
    });
    if (blocked > 0) {
      insights.push({
        type: 'anomaly',
        message: `${blocked} task${blocked > 1 ? 's are' : ' is'} currently blocked.`,
        severity: 'warning',
      });
    }

    // Velocity: tasks completed this week vs prior week.
    const [completedThisWeek, completedLastWeek] = await Promise.all([
      this.prisma.taskActivityLog.count({
        where: {
          task: base,
          action: 'STATUS_CHANGED',
          details: { path: ['to'], equals: 'DONE' },
          createdAt: { gte: oneWeekAgo },
        },
      }),
      this.prisma.taskActivityLog.count({
        where: {
          task: base,
          action: 'STATUS_CHANGED',
          details: { path: ['to'], equals: 'DONE' },
          createdAt: { gte: twoWeeksAgo, lt: oneWeekAgo },
        },
      }),
    ]);

    if (completedThisWeek > 0 || completedLastWeek > 0) {
      const trend = completedThisWeek > completedLastWeek ? '↑' : completedThisWeek < completedLastWeek ? '↓' : '→';
      insights.push({
        type: 'trend',
        message: `Velocity: ${completedThisWeek} task${completedThisWeek !== 1 ? 's' : ''} completed this week ${trend} (vs ${completedLastWeek} last week).`,
        severity: completedThisWeek < completedLastWeek / 2 && completedLastWeek > 2 ? 'warning' : 'info',
      });
    }

    return insights;
  }

  /** Returns a Prisma TaskWhereInput that mirrors REST API task visibility rules. */
  private async buildVisibilityWhere(user: AuthUser): Promise<Prisma.TaskWhereInput> {
    if (user.role === Role.OWNER) {
      const orgIds = await getDescendantOrgIds(this.prisma, user.orgId);
      return { orgId: { in: orgIds } };
    }
    if (user.role === Role.VIEWER) {
      return { orgId: user.orgId, assigneeId: user.id };
    }
    return { orgId: user.orgId };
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
