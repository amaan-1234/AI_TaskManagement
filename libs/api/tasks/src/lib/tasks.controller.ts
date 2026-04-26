import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Delete,
  Param,
  Query,
  ParseUUIDPipe,
  UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { ConfigService } from '@nestjs/config';
import { TasksService } from './tasks.service';
import { CreateTaskDto, UpdateTaskDto, TaskFilterDto, AcceptTagSuggestionsDto } from './dto/task.dto';
import { CurrentUser, Roles, RolesGuard } from '@org/api/auth';
import { Role } from '@prisma/client';
import { AutoTaggingService } from '@org/ai/insights';
import { ok } from '@org/shared/types';
import type { AuthUser } from '@org/shared/types';

@ApiTags('Tasks')
@ApiBearerAuth()
@Controller('tasks')
@UseGuards(RolesGuard)
export class TasksController {
  constructor(
    private readonly tasksService: TasksService,
    private readonly autoTagging: AutoTaggingService,
    private readonly config: ConfigService,
  ) {}

  @Post()
  @ApiOperation({ summary: 'Create a new task' })
  async create(@Body() dto: CreateTaskDto, @CurrentUser() user: AuthUser) {
    const task = await this.tasksService.create(dto, user);

    let suggestions = null;
    if (
      this.config.get('FEATURE_AUTO_TAGGING', 'true') === 'true' &&
      (!dto.category || !dto.priority || !dto.tags?.length)
    ) {
      suggestions = await this.autoTagging.suggest(dto.title, dto.description, user.orgId);
    }

    return ok(task, suggestions ? { suggestions } : undefined);
  }

  @Get()
  @ApiOperation({ summary: 'List tasks with filtering and pagination' })
  async findAll(@Query() filter: TaskFilterDto, @CurrentUser() user: AuthUser) {
    const result = await this.tasksService.findAll(filter, user);
    return ok(result.tasks, result.meta);
  }

  // Static routes must be declared before parameterised /:id routes so Express
  // routes them correctly without relying on implicit NestJS reordering.
  @Get('suggest-tags')
  @ApiOperation({ summary: 'Get AI tag suggestions for a new task (pre-creation)' })
  async suggestTagsPreCreate(
    @Query('title') title: string,
    @Query('description') description: string | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    if (!title?.trim()) return ok(null);
    const suggestions = await this.autoTagging.suggest(title.trim(), description, user.orgId);
    return ok(suggestions);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a single task by ID' })
  async findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    const task = await this.tasksService.findOne(id, user);
    return ok(task);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a task' })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTaskDto,
    @CurrentUser() user: AuthUser,
  ) {
    const task = await this.tasksService.update(id, dto, user);
    return ok(task);
  }

  @Delete(':id')
  @Roles(Role.ADMIN, Role.OWNER)
  @ApiOperation({ summary: 'Delete a task (Admin+)' })
  async remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    const result = await this.tasksService.remove(id, user);
    return ok(result);
  }

  @Get(':id/activity')
  @ApiOperation({ summary: 'Get task activity log' })
  async getActivity(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    const activity = await this.tasksService.getActivity(id, user);
    return ok(activity);
  }

  @Get(':id/tag-suggestions')
  @ApiOperation({ summary: 'Get AI tag suggestions for an existing task' })
  async getTagSuggestions(@Param('id', ParseUUIDPipe) id: string) {
    const suggestions = await this.autoTagging.suggestForTask(id);
    return ok(suggestions);
  }

  @Post(':id/tagging-feedback')
  @ApiOperation({ summary: 'Submit feedback on AI tag suggestions' })
  async taggingFeedback(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AcceptTagSuggestionsDto,
    @CurrentUser() user: AuthUser,
  ) {
    await this.autoTagging.recordFeedback(id, user.id, dto);
    return ok({ recorded: true });
  }
}
