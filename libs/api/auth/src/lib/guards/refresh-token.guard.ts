import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaService } from '@org/shared/utils';
import * as bcrypt from 'bcrypt';

@Injectable()
export class RefreshTokenGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const { refreshToken, userId } = request.body ?? {};

    if (!refreshToken || !userId) {
      throw new UnauthorizedException('refreshToken and userId are required');
    }

    const storedTokens = await this.prisma.refreshToken.findMany({
      where: {
        userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
    });

    if (storedTokens.length === 0) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    for (const stored of storedTokens) {
      const matches = await bcrypt.compare(refreshToken, stored.tokenHash);
      if (matches) {
        request.user = { userId, rawToken: refreshToken, storedTokenId: stored.id };
        return true;
      }
    }

    throw new UnauthorizedException('Invalid or expired refresh token');
  }
}
