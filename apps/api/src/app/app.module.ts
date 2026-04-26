import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { ScheduleModule } from '@nestjs/schedule';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import * as Joi from 'joi';

import { PrismaModule, GlobalExceptionFilter } from '@org/shared/utils';
import { AuthModule, JwtAuthGuard } from '@org/api/auth';
import { TasksModule } from '@org/api/tasks';
import { ChatModule } from '@org/api/chat';
import { AdminModule } from '@org/api/admin';
import { ReportsModule } from '@org/api/reports';
import { EmbeddingsModule } from '@org/ai/embeddings';
import { HealthController } from './health.controller';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
      validationSchema: Joi.object({
        DATABASE_URL: Joi.string().required(),
        JWT_SECRET: Joi.string().min(32).required(),
        JWT_ACCESS_EXPIRY: Joi.string().default('15m'),
        JWT_REFRESH_EXPIRY: Joi.string().default('7d'),
        // LLM
        LLM_PROVIDER: Joi.string().valid('ollama', 'openai', 'anthropic').required(),
        LLM_API_KEY: Joi.string().required(),
        LLM_MODEL: Joi.string().required(),
        LLM_BASE_URL: Joi.string().uri().optional(), // defaults per-provider in services
        // Embeddings
        EMBEDDING_PROVIDER: Joi.string().valid('ollama', 'openai').default('ollama'),
        EMBEDDING_API_KEY: Joi.string().required(),
        EMBEDDING_MODEL: Joi.string().required(),
        EMBEDDING_DIMENSIONS: Joi.number().integer().required(),
        EMBEDDING_BASE_URL: Joi.string().uri().optional(), // defaults per-provider in services
        // Vector store
        VECTOR_STORE: Joi.string().valid('pgvector', 'chroma', 'qdrant').default('pgvector'),
        VECTOR_STORE_URL: Joi.string().uri().optional(),
        CHROMA_URL: Joi.string().uri().optional(),
        // Guardrails & rate limiting
        MAX_CHAT_REQUESTS_PER_MINUTE: Joi.number().integer().min(1).default(20),
        CANARY_TOKEN: Joi.string().default('__SYSTEM_BOUNDARY_42__'),
        // Email (SMTP) — optional; emails are logged to console when not configured
        MAIL_FROM:   Joi.string().optional(),
        SMTP_HOST:   Joi.string().optional(),
        SMTP_PORT:   Joi.number().integer().default(587),
        SMTP_USER:   Joi.string().optional(),
        SMTP_PASS:   Joi.string().optional(),
        FRONTEND_URL: Joi.string().uri().default('http://localhost:4200'),
        // Feature flags
        FEATURE_INTENT_DETECTION: Joi.string().valid('true', 'false').default('true'),
        FEATURE_AUTO_TAGGING: Joi.string().valid('true', 'false').default('true'),
        FEATURE_GUARDRAILS: Joi.string().valid('true', 'false').default('true'),
        LOG_LLM_INTERACTIONS: Joi.string().valid('true', 'false').default('true'),
      }),
    }),
    EventEmitterModule.forRoot(),
    ThrottlerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => [
        { ttl: 60000, limit: config.get<number>('MAX_CHAT_REQUESTS_PER_MINUTE', 20) },
      ],
    }),
    ScheduleModule.forRoot(),
    PrismaModule,
    AuthModule,
    TasksModule,
    ChatModule,
    AdminModule,
    ReportsModule,
    EmbeddingsModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_FILTER, useClass: GlobalExceptionFilter },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule {}
