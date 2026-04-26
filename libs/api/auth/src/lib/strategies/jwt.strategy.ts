import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '@org/shared/utils';
import { AuthUser, JwtPayload } from '@org/shared/types';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.getOrThrow<string>('JWT_SECRET'),
    });
  }

  async validate(payload: JwtPayload): Promise<AuthUser> {
    if (payload.type !== 'access') throw new UnauthorizedException();

    const [user, membership] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: payload.sub } }),
      this.prisma.orgMembership.findUnique({
        where: { userId_orgId: { userId: payload.sub, orgId: payload.orgId } },
        include: { org: { select: { name: true } } },
      }),
    ]);

    if (!user) throw new UnauthorizedException();

    // Always read role from DB so a demoted user can't retain elevated access
    // until their token expires. Falls back to JWT claim if membership is missing.
    const role = membership?.role ?? payload.role;

    return {
      id: payload.sub,
      email: payload.email,
      name: user.name,
      orgId: payload.orgId,
      orgName: membership?.org?.name ?? payload.orgId,
      role,
    };
  }
}
