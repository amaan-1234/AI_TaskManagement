import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { InsightsService } from '@org/ai/insights';
import { CurrentUser, RolesGuard } from '@org/api/auth';
import { ok } from '@org/shared/types';
import type { AuthUser } from '@org/shared/types';

@ApiTags('Reports')
@ApiBearerAuth()
@Controller('reports')
@UseGuards(RolesGuard)
export class ReportsController {
  constructor(private readonly insights: InsightsService) {}

  @Get('insights')
  @ApiOperation({ summary: 'Get AI-generated productivity insights' })
  async getInsights(@CurrentUser() user: AuthUser) {
    const insights = await this.insights.getInsights(user);
    return ok(insights);
  }

  @Get('standup')
  @ApiOperation({ summary: 'Generate daily standup report' })
  async getStandup(@CurrentUser() user: AuthUser) {
    const report = await this.insights.generateStandupReport(user);
    return ok({ report });
  }
}
