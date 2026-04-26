import {
  Controller, Get, Patch, Post, Delete, Param, Body, UseGuards,
  ParseUUIDPipe, BadRequestException, ForbiddenException,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { IsEnum, IsEmail, IsString } from 'class-validator';
import { ConfigService } from '@nestjs/config';
import { PrismaService, MailService } from '@org/shared/utils';
import { InsightsService } from '@org/ai/insights';
import { AutoTaggingService } from '@org/ai/insights';
import { CurrentUser, Roles, RolesGuard } from '@org/api/auth';
import { Role } from '@prisma/client';
import { ok } from '@org/shared/types';
import type { AuthUser } from '@org/shared/types';

class UpdateRoleDto {
  @IsEnum(Role)
  role!: Role;
}

class CreateInviteDto {
  @IsEmail()
  email!: string;

  @IsEnum(Role)
  role!: Role;
}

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
    private readonly config: ConfigService,
    private readonly mail: MailService,
  ) {}

  @Get('members')
  @ApiOperation({ summary: 'List all org members with roles (Admin+)' })
  async getMembers(@CurrentUser() user: AuthUser) {
    const memberships = await this.prisma.orgMembership.findMany({
      where: { orgId: user.orgId },
      include: { user: { select: { id: true, name: true, email: true } } },
      orderBy: { role: 'asc' },
    });
    return ok(memberships.map(m => ({
      userId: m.userId,
      name: m.user.name,
      email: m.user.email,
      role: m.role,
      joinedAt: m.createdAt,
    })));
  }

  @Patch('members/:userId/role')
  @ApiOperation({ summary: 'Update a member\'s role (Admin+; ADMIN cannot promote above MEMBER)' })
  async updateMemberRole(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: UpdateRoleDto,
    @CurrentUser() user: AuthUser,
  ) {
    if (userId === user.id) throw new BadRequestException('Cannot change your own role');

    // ADMIN can only assign VIEWER or MEMBER — only OWNER can assign ADMIN or OWNER.
    if (user.role === Role.ADMIN && (dto.role === Role.ADMIN || dto.role === Role.OWNER)) {
      throw new ForbiddenException('Admins can only assign VIEWER or MEMBER');
    }

    // Prevent removing the last OWNER.
    if (dto.role !== Role.OWNER) {
      const ownerCount = await this.prisma.orgMembership.count({
        where: { orgId: user.orgId, role: Role.OWNER },
      });
      const targetIsOwner = await this.prisma.orgMembership.findFirst({
        where: { userId, orgId: user.orgId, role: Role.OWNER },
      });
      if (targetIsOwner && ownerCount === 1) {
        throw new BadRequestException('Cannot demote the only owner');
      }
    }

    await this.prisma.orgMembership.update({
      where: { userId_orgId: { userId, orgId: user.orgId } },
      data: { role: dto.role },
    });
    return ok({ updated: true });
  }

  @Get('ai/metrics')
  @ApiOperation({ summary: 'Get AI usage metrics with latency percentiles (Admin+)' })
  async getAiMetrics(@CurrentUser() user: AuthUser) {
    const orgFilter = { user: { memberships: { some: { orgId: user.orgId } } } };

    const [logs, taggingAccuracy, injectionAttempts, latencyRows] = await Promise.all([
      this.prisma.llmLog.aggregate({
        where: orgFilter,
        _count: true,
        _avg: { retrievalLatencyMs: true, inputTokens: true, outputTokens: true },
        _min: { retrievalLatencyMs: true },
        _max: { retrievalLatencyMs: true },
        _sum: { inputTokens: true, outputTokens: true },
      }),
      this.autoTagging.getAccuracyMetrics(user.orgId),
      this.prisma.llmLog.count({ where: { ...orgFilter, injectionDetected: true } }),
      // Fetch raw latency values to compute percentiles in-process.
      // Capped at 1000 most recent rows — sufficient for p50/p95 without a full table scan.
      this.prisma.llmLog.findMany({
        where: { ...orgFilter, retrievalLatencyMs: { not: null } },
        select: { retrievalLatencyMs: true },
        orderBy: { createdAt: 'desc' },
        take: 1000,
      }),
    ]);

    const latencies = latencyRows
      .map(r => r.retrievalLatencyMs as number)
      .sort((a, b) => a - b);

    const percentile = (p: number) => {
      if (latencies.length === 0) return 0;
      const idx = Math.ceil((p / 100) * latencies.length) - 1;
      return latencies[Math.max(0, idx)];
    };

    return ok({
      totalRequests: logs._count,
      retrievalLatency: {
        avgMs:  Math.round(logs._avg.retrievalLatencyMs ?? 0),
        minMs:  logs._min.retrievalLatencyMs ?? 0,
        maxMs:  logs._max.retrievalLatencyMs ?? 0,
        p50Ms:  percentile(50),
        p95Ms:  percentile(95),
        p99Ms:  percentile(99),
        sampleSize: latencies.length,
      },
      tokens: {
        avgInput:   Math.round(logs._avg.inputTokens ?? 0),
        avgOutput:  Math.round(logs._avg.outputTokens ?? 0),
        totalUsed:  (logs._sum.inputTokens ?? 0) + (logs._sum.outputTokens ?? 0),
      },
      guardrails: { injectionAttempts },
      taggingAccuracy,
    });
  }

  @Post('invitations')
  @ApiOperation({ summary: 'Create an invitation link for a new member (Admin+)' })
  async createInvitation(@Body() dto: CreateInviteDto, @CurrentUser() user: AuthUser) {
    // ADMINs can only invite VIEWER or MEMBER
    if (user.role === Role.ADMIN && (dto.role === Role.ADMIN || dto.role === Role.OWNER)) {
      throw new ForbiddenException('Admins can only invite VIEWER or MEMBER');
    }

    const existing = await this.prisma.invitation.findFirst({
      where: { orgId: user.orgId, email: dto.email, acceptedAt: null, expiresAt: { gt: new Date() } },
    });
    if (existing) throw new BadRequestException('An active invitation already exists for this email');

    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);

    const invite = await this.prisma.invitation.create({
      data: { orgId: user.orgId, email: dto.email, role: dto.role, createdById: user.id, expiresAt },
    });

    const frontendUrl = this.config.get('FRONTEND_URL', 'http://localhost:4200');
    const inviteUrl = `${frontendUrl}/auth/accept-invite?token=${invite.token}`;

    // Fetch org name for the email
    const org = await this.prisma.organization.findUnique({ where: { id: user.orgId }, select: { name: true } });
    await this.mail.sendInvite(invite.email, org?.name ?? 'your workspace', invite.role, inviteUrl);

    return ok({
      inviteUrl,
      email: invite.email,
      role: invite.role,
      expiresAt: invite.expiresAt,
    });
  }

  @Get('invitations')
  @ApiOperation({ summary: 'List pending invitations for this org (Admin+)' })
  async listInvitations(@CurrentUser() user: AuthUser) {
    const invitations = await this.prisma.invitation.findMany({
      where: { orgId: user.orgId, acceptedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true, email: true, role: true, expiresAt: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    });
    return ok(invitations);
  }

  @Delete('invitations/:id')
  @ApiOperation({ summary: 'Revoke a pending invitation (Admin+)' })
  async revokeInvitation(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    const invite = await this.prisma.invitation.findFirst({ where: { id, orgId: user.orgId } });
    if (!invite) throw new BadRequestException('Invitation not found');
    await this.prisma.invitation.delete({ where: { id } });
    return ok({ revoked: true });
  }
}
