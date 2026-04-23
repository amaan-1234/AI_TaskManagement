import {
  Controller,
  Post,
  Get,
  Delete,
  Body,
  Query,
  Res,
  HttpCode,
  HttpStatus,
  UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { Response } from 'express';
import { Throttle } from '@nestjs/throttler';
import { ChatService } from './chat.service';
import { ChatAskDto, ChatHistoryQueryDto } from './dto/chat.dto';
import { CurrentUser, RolesGuard } from '@org/api/auth';
import { ok } from '@org/shared/types';
import type { AuthUser } from '@org/shared/types';

@ApiTags('Chat')
@ApiBearerAuth()
@Controller('chat')
@UseGuards(RolesGuard)
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  @Post('ask')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @ApiOperation({ summary: 'Ask a question (SSE streaming response)' })
  async ask(
    @Body() dto: ChatAskDto,
    @CurrentUser() user: AuthUser,
    @Res() res: Response,
  ) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    const session = await this.chatService.getOrCreateSession(user.id, user.orgId, dto.sessionId);

    try {
      const stream = this.chatService.streamResponse(dto.message, user, session.id);

      for await (const chunk of stream) {
        if (chunk.type === 'token') {
          res.write(`data: ${JSON.stringify({ type: 'token', data: chunk.data })}\n\n`);
        } else if (chunk.type === 'sources') {
          res.write(`data: ${JSON.stringify({ type: 'sources', data: chunk.data })}\n\n`);
        } else if (chunk.type === 'intent') {
          res.write(`data: ${JSON.stringify({ type: 'intent', data: chunk.data })}\n\n`);
        } else if (chunk.type === 'error') {
          res.write(`data: ${JSON.stringify({ type: 'error', data: chunk.data })}\n\n`);
        }

        if (typeof (res as unknown as { flush?: () => void }).flush === 'function') {
          (res as unknown as { flush: () => void }).flush();
        }
      }
    } catch (err) {
      res.write(`data: ${JSON.stringify({ type: 'error', data: 'An unexpected error occurred.' })}\n\n`);
    } finally {
      res.write('data: [DONE]\n\n');
      res.end();
    }
  }

  @Post('confirm')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Confirm a pending intent action (create/update/delete)' })
  async confirmAction(
    @Body() body: { intent: string; params: Record<string, unknown>; sessionId: string },
    @CurrentUser() user: AuthUser,
  ) {
    const result = await this.chatService.executeMutation(
      body.intent as import('@org/shared/types').ChatIntent,
      body.params,
      user,
      body.sessionId,
    );
    return ok(result);
  }

  @Get('history')
  @ApiOperation({ summary: 'Get paginated chat history' })
  async getHistory(
    @Query() query: ChatHistoryQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    const result = await this.chatService.getHistory(
      user.id,
      query.limit ? Number(query.limit) : 20,
      query.before,
    );
    return ok(result.messages, result.meta);
  }

  @Delete('history')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Clear all chat history for the current user' })
  async clearHistory(@CurrentUser() user: AuthUser) {
    await this.chatService.clearHistory(user.id);
    return ok({ cleared: true });
  }
}
