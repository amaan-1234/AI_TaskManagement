import {
  Injectable,
  UnauthorizedException,
  ConflictException,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '@org/shared/utils';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { Role } from '@prisma/client';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
  ) {}

  async register(email: string, name: string, password: string, orgName: string) {
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) throw new ConflictException('Email already registered');

    const passwordHash = await bcrypt.hash(password, 12);

    const result = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { email, name, passwordHash },
      });

      const org = await tx.organization.create({
        data: { name: orgName },
      });

      await tx.orgMembership.create({
        data: { userId: user.id, orgId: org.id, role: Role.OWNER },
      });

      return { user, org };
    });

    return this.issueTokens(result.user.id, result.user.email, result.org.id, Role.OWNER);
  }

  async login(email: string, password: string) {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) throw new UnauthorizedException('Invalid credentials');

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) throw new UnauthorizedException('Invalid credentials');

    const membership = await this.prisma.orgMembership.findFirst({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
    });

    if (!membership) throw new UnauthorizedException('No organization membership found');

    return this.issueTokens(user.id, user.email, membership.orgId, membership.role);
  }

  async refresh(userId: string, storedTokenId: string) {
    // Delete the old token (rotation)
    await this.prisma.refreshToken.delete({ where: { id: storedTokenId } });

    const membership = await this.prisma.orgMembership.findFirst({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });

    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });

    return this.issueTokens(userId, user.email, membership!.orgId, membership!.role);
  }

  async logout(userId: string, rawToken: string) {
    const storedTokens = await this.prisma.refreshToken.findMany({
      where: { userId, revokedAt: null },
    });

    for (const stored of storedTokens) {
      const matches = await bcrypt.compare(rawToken, stored.tokenHash);
      if (matches) {
        await this.prisma.refreshToken.update({
          where: { id: stored.id },
          data: { revokedAt: new Date() },
        });
        return;
      }
    }
  }

  async getProfile(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: {
        memberships: { include: { org: true } },
      },
    });

    const { passwordHash: _, ...safe } = user;
    return safe;
  }

  /** Returns info about an invite (org name + role) without requiring auth. */
  async getInviteInfo(token: string) {
    const invite = await this.prisma.invitation.findUnique({
      where: { token },
      include: { org: { select: { name: true } } },
    });
    if (!invite) throw new NotFoundException('Invitation not found or expired');
    if (invite.acceptedAt) throw new BadRequestException('Invitation already used');
    if (invite.expiresAt < new Date()) throw new BadRequestException('Invitation has expired');
    return { orgName: invite.org.name, role: invite.role, email: invite.email };
  }

  /** Creates user + joins existing org (does NOT create a new org). */
  async acceptInvite(token: string, name: string, password: string) {
    const invite = await this.prisma.invitation.findUnique({
      where: { token },
      include: { org: true },
    });
    if (!invite) throw new NotFoundException('Invitation not found');
    if (invite.acceptedAt) throw new BadRequestException('Invitation already used');
    if (invite.expiresAt < new Date()) throw new BadRequestException('Invitation has expired');

    const existing = await this.prisma.user.findUnique({ where: { email: invite.email } });
    if (existing) throw new ConflictException('An account with this email already exists. Please log in.');

    const passwordHash = await bcrypt.hash(password, 12);

    const result = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({ data: { email: invite.email, name, passwordHash } });
      await tx.orgMembership.create({ data: { userId: user.id, orgId: invite.orgId, role: invite.role } });
      await tx.invitation.update({ where: { id: invite.id }, data: { acceptedAt: new Date() } });
      return { user };
    });

    return this.issueTokens(result.user.id, result.user.email, invite.orgId, invite.role);
  }

  private async issueTokens(userId: string, email: string, orgId: string, role: Role) {
    const payload = { sub: userId, email, orgId, role, type: 'access' };
    const accessToken = this.jwtService.sign(payload);

    const rawRefresh = crypto.randomBytes(64).toString('hex');
    const tokenHash = await bcrypt.hash(rawRefresh, 10);

    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);

    await this.prisma.refreshToken.create({
      data: { userId, tokenHash, expiresAt },
    });

    return {
      accessToken,
      refreshToken: rawRefresh,
      expiresIn: 15 * 60,
    };
  }
}
