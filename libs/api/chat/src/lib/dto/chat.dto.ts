import { IsString, IsOptional, IsUUID, MinLength, MaxLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ChatAskDto {
  @ApiProperty({ example: 'What bugs have we fixed this sprint?' })
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  message!: string;

  @ApiPropertyOptional()
  @IsUUID()
  @IsOptional()
  sessionId?: string;
}

export class ChatHistoryQueryDto {
  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  limit?: number;

  @ApiPropertyOptional({ description: 'Session ID to load history from; defaults to latest session' })
  @IsUUID()
  @IsOptional()
  sessionId?: string;

  @ApiPropertyOptional({ description: 'Message ID cursor for pagination (load messages before this ID)' })
  @IsUUID()
  @IsOptional()
  before?: string;
}
