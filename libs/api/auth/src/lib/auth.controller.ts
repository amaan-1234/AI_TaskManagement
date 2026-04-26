import {
  Controller,
  Post,
  Body,
  Get,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { RegisterDto, LoginDto, RefreshDto, LogoutDto, AcceptInviteDto } from './dto/auth.dto';
import { Public } from './decorators/public.decorator';
import { CurrentUser } from './decorators/current-user.decorator';
import { RefreshTokenGuard } from './guards/refresh-token.guard';
import { ok } from '@org/shared/types';
import type { AuthUser } from '@org/shared/types';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('register')
  @ApiOperation({ summary: 'Register a new user and create their organization' })
  async register(@Body() dto: RegisterDto) {
    const tokens = await this.authService.register(dto.email, dto.name, dto.password, dto.orgName);
    return ok(tokens);
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Login and receive JWT tokens' })
  async login(@Body() dto: LoginDto) {
    const tokens = await this.authService.login(dto.email, dto.password);
    return ok(tokens);
  }

  @Public()
  @UseGuards(RefreshTokenGuard)
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Rotate refresh token' })
  async refresh(@Body() dto: RefreshDto, @CurrentUser() user: { userId: string; rawToken: string; storedTokenId: string }) {
    const tokens = await this.authService.refresh(user.userId, user.storedTokenId);
    return ok(tokens);
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Revoke refresh token' })
  async logout(@Body() dto: LogoutDto, @CurrentUser() user: AuthUser) {
    await this.authService.logout(user.id, dto.refreshToken);
    return ok({ message: 'Logged out successfully' });
  }

  @Get('profile')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get current user profile' })
  async profile(@CurrentUser() user: AuthUser) {
    const profile = await this.authService.getProfile(user.id);
    return ok(profile);
  }

  @Public()
  @Get('invite-info')
  @ApiOperation({ summary: 'Get invite details (org name + role) — no auth required' })
  async inviteInfo(@Query('token') token: string) {
    const info = await this.authService.getInviteInfo(token);
    return ok(info);
  }

  @Public()
  @Post('accept-invite')
  @ApiOperation({ summary: 'Accept an invitation and create account in existing org' })
  async acceptInvite(@Body() dto: AcceptInviteDto) {
    const tokens = await this.authService.acceptInvite(dto.token, dto.name, dto.password);
    return ok(tokens);
  }
}
