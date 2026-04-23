import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { PrismaService } from '@org/shared/utils';
import { InsightsService } from '@org/ai/insights';
import { AutoTaggingService } from '@org/ai/insights';
import { CurrentUser, Roles, RolesGuard } from '@org/api/auth';
import { Role } from '@prisma/client';
import { ok } from '@org/shared/types';
import type { AuthUser } from '@org/shared/types';

@ApiTags('Admin')
@ApiBearerAuth()
@Controller('admin')
@UseGuards(RolesGuard)
@Roles(Role.ADMIN, Role.OWNER)
export class AdminController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly insights: InsightsService,
    private readonly autoTagging: AutoTaggingService,
  ) {}

  @Get('ai/metrics')
  @ApiOperation({ summary: 'Get AI usage metrics (Admin+)' })
  async getAiMetrics(@CurrentUser() user: AuthUser) {
    const [logs, taggingAccuracy] = await Promise.all([
      this.prisma.llmLog.aggregate({
        where: { user: { memberships: { some: { orgId: user.orgId } } } },
        _count: true,
        _avg: { retrievalLatencyMs: true, inputTokens: true, outputTokens: true },
        _sum: { inputTokens: true, outputTokens: true },
      }),
      this.autoTagging.getAccuracyMetrics(user.orgId),
    ]);

    const injectionAttempts = await this.prisma.llmLog.count({
      where: {
        injectionDetected: true,
        user: { memberships: { some: { orgId: user.orgId } } },
      },
    });

    return ok({
      totalRequests: logs._count,
      avgRetrievalLatencyMs: Math.round(logs._avg.retrievalLatencyMs ?? 0),
      totalTokensUsed: (logs._sum.inputTokens ?? 0) + (logs._sum.outputTokens ?? 0),
      injectionAttempts,
      taggingAccuracy,
    });
  }
}
