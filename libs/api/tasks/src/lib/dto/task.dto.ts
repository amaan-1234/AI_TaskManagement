import {
  IsString,
  IsOptional,
  IsEnum,
  IsArray,
  IsDateString,
  IsUUID,
  MinLength,
  MaxLength,
  IsBoolean,
  IsInt,
  Min,
  Max,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { TaskStatus, TaskPriority } from '@prisma/client';

export class CreateTaskDto {
  @ApiProperty({ example: 'Fix login redirect bug' })
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  title!: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  description?: string;

  @ApiPropertyOptional({ enum: TaskStatus })
  @IsEnum(TaskStatus)
  @IsOptional()
  status?: TaskStatus;

  @ApiPropertyOptional({ enum: TaskPriority })
  @IsEnum(TaskPriority)
  @IsOptional()
  priority?: TaskPriority;

  @ApiPropertyOptional({ example: 'Work' })
  @IsString()
  @IsOptional()
  category?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  tags?: string[];

  @ApiPropertyOptional()
  @IsDateString()
  @IsOptional()
  dueDate?: string;

  @ApiPropertyOptional()
  @IsUUID()
  @IsOptional()
  assigneeId?: string;

  @ApiPropertyOptional({ example: 'Medium' })
  @IsString()
  @IsOptional()
  effortEstimate?: string;

  @ApiPropertyOptional({ example: 'weekly', enum: ['none', 'daily', 'weekly', 'monthly'] })
  @IsString()
  @IsOptional()
  recurrence?: string;

  @ApiPropertyOptional({ example: 4, description: '0-6 for weekly (Mon=0), 1-31 for monthly' })
  @IsInt()
  @Min(0)
  @Max(31)
  @IsOptional()
  recurrenceDay?: number;

  @ApiPropertyOptional({ example: '15:00', description: 'HH:MM format' })
  @IsString()
  @IsOptional()
  recurrenceTime?: string;
}

export class UpdateTaskDto extends PartialType(CreateTaskDto) {}

export class TaskFilterDto {
  @ApiPropertyOptional({ enum: TaskStatus })
  @IsEnum(TaskStatus)
  @IsOptional()
  status?: TaskStatus;

  @ApiPropertyOptional({ enum: TaskPriority })
  @IsEnum(TaskPriority)
  @IsOptional()
  priority?: TaskPriority;

  @ApiPropertyOptional()
  @IsUUID()
  @IsOptional()
  assigneeId?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  category?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  search?: string;

  @ApiPropertyOptional({ description: 'Use semantic (embedding) search instead of keyword' })
  @IsBoolean()
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  semanticSearch?: boolean;

  @ApiPropertyOptional({ default: 1 })
  @IsInt()
  @Min(1)
  @IsOptional()
  @Type(() => Number)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20 })
  @IsInt()
  @Min(1)
  @Max(100)
  @IsOptional()
  @Type(() => Number)
  limit?: number = 20;

  @ApiPropertyOptional({ enum: ['asc', 'desc'], description: 'Sort by due date (asc = soonest first)' })
  @IsString()
  @IsOptional()
  sortByDue?: 'asc' | 'desc';
}

export class AcceptTagSuggestionsDto {
  @ApiPropertyOptional({ description: 'Category the model suggested' })
  @IsString()
  @IsOptional()
  suggestedCategory?: string;

  @ApiPropertyOptional({ description: 'Priority the model suggested' })
  @IsString()
  @IsOptional()
  suggestedPriority?: string;

  @ApiPropertyOptional({ type: [String], description: 'Tags the model suggested' })
  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  suggestedTags?: string[];

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  acceptedCategory?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  acceptedPriority?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  acceptedTags?: string[];

  @ApiProperty()
  @IsBoolean()
  wasAccepted!: boolean;
}
