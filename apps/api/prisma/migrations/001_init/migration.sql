-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Enums
CREATE TYPE "Role" AS ENUM ('VIEWER', 'MEMBER', 'ADMIN', 'OWNER');
CREATE TYPE "TaskStatus" AS ENUM ('TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE', 'BLOCKED');
CREATE TYPE "TaskPriority" AS ENUM ('CRITICAL', 'HIGH', 'MEDIUM', 'LOW');

-- Users
CREATE TABLE "users" (
  "id" UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  "email" TEXT UNIQUE NOT NULL,
  "name" TEXT NOT NULL,
  "password_hash" TEXT NOT NULL,
  "created_at" TIMESTAMP NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Organizations
CREATE TABLE "organizations" (
  "id" UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  "name" TEXT NOT NULL,
  "parent_id" UUID REFERENCES "organizations"("id"),
  "created_at" TIMESTAMP NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Org Memberships
CREATE TABLE "org_memberships" (
  "id" UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "org_id" UUID NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "role" "Role" NOT NULL DEFAULT 'MEMBER',
  "created_at" TIMESTAMP NOT NULL DEFAULT NOW(),
  UNIQUE("user_id", "org_id")
);

-- Tasks
CREATE TABLE "tasks" (
  "id" UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  "title" TEXT NOT NULL,
  "description" TEXT,
  "status" "TaskStatus" NOT NULL DEFAULT 'TODO',
  "priority" "TaskPriority" NOT NULL DEFAULT 'MEDIUM',
  "category" TEXT,
  "tags" TEXT[] DEFAULT '{}',
  "due_date" TIMESTAMP,
  "org_id" UUID NOT NULL REFERENCES "organizations"("id"),
  "assignee_id" UUID REFERENCES "users"("id"),
  "created_by_id" UUID NOT NULL,
  "effort_estimate" TEXT,
  "created_at" TIMESTAMP NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX "tasks_org_id_idx" ON "tasks"("org_id");
CREATE INDEX "tasks_assignee_id_idx" ON "tasks"("assignee_id");
CREATE INDEX "tasks_status_idx" ON "tasks"("status");
CREATE INDEX "tasks_created_at_idx" ON "tasks"("created_at");

-- Task Activity Logs
CREATE TABLE "task_activity_logs" (
  "id" UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  "task_id" UUID NOT NULL REFERENCES "tasks"("id") ON DELETE CASCADE,
  "user_id" UUID NOT NULL REFERENCES "users"("id"),
  "action" TEXT NOT NULL,
  "details" JSONB NOT NULL DEFAULT '{}',
  "created_at" TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX "task_activity_logs_task_id_idx" ON "task_activity_logs"("task_id");

-- Task Embeddings (pgvector)
CREATE TABLE "task_embeddings" (
  "id" UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  "task_id" UUID UNIQUE NOT NULL REFERENCES "tasks"("id") ON DELETE CASCADE,
  "org_id" UUID NOT NULL,
  "role_visibility" TEXT NOT NULL DEFAULT 'all',
  "assignee_ids" UUID[] DEFAULT '{}',
  "embedding" vector(768),
  "content_hash" TEXT NOT NULL,
  "embedding_text" TEXT NOT NULL,
  "prompt_version" TEXT NOT NULL DEFAULT 'v1.0.0',
  "created_at" TIMESTAMP NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMP NOT NULL DEFAULT NOW()
);

-- IVFFlat index for cosine similarity search (cosine ops)
CREATE INDEX ON "task_embeddings" USING ivfflat ("embedding" vector_cosine_ops) WITH (lists = 100);
CREATE INDEX "task_embeddings_org_id_idx" ON "task_embeddings"("org_id");

-- Chat Sessions
CREATE TABLE "chat_sessions" (
  "id" UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "org_id" UUID NOT NULL,
  "created_at" TIMESTAMP NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX "chat_sessions_user_id_idx" ON "chat_sessions"("user_id");

-- Chat Messages
CREATE TABLE "chat_messages" (
  "id" UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  "session_id" UUID NOT NULL REFERENCES "chat_sessions"("id") ON DELETE CASCADE,
  "role" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "sources" JSONB,
  "tokens_used" INTEGER,
  "created_at" TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX "chat_messages_session_id_idx" ON "chat_messages"("session_id");
CREATE INDEX "chat_messages_created_at_idx" ON "chat_messages"("created_at");

-- Refresh Tokens
CREATE TABLE "refresh_tokens" (
  "id" UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "token_hash" TEXT NOT NULL,
  "expires_at" TIMESTAMP NOT NULL,
  "revoked_at" TIMESTAMP,
  "created_at" TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX "refresh_tokens_user_id_idx" ON "refresh_tokens"("user_id");
CREATE INDEX "refresh_tokens_token_hash_idx" ON "refresh_tokens"("token_hash");

-- LLM Logs
CREATE TABLE "llm_logs" (
  "id" UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  "user_id" UUID REFERENCES "users"("id"),
  "prompt_version" TEXT NOT NULL DEFAULT 'v1.0.0',
  "input_tokens" INTEGER,
  "output_tokens" INTEGER,
  "retrieval_latency_ms" INTEGER,
  "similarity_scores" JSONB,
  "canary_flagged" BOOLEAN NOT NULL DEFAULT FALSE,
  "injection_detected" BOOLEAN NOT NULL DEFAULT FALSE,
  "input_summary" TEXT,
  "output_summary" TEXT,
  "created_at" TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX "llm_logs_user_id_idx" ON "llm_logs"("user_id");
CREATE INDEX "llm_logs_created_at_idx" ON "llm_logs"("created_at");

-- AI Tagging Feedback
CREATE TABLE "ai_tagging_feedback" (
  "id" UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  "task_id" UUID NOT NULL REFERENCES "tasks"("id") ON DELETE CASCADE,
  "user_id" UUID NOT NULL REFERENCES "users"("id"),
  "suggested_category" TEXT,
  "accepted_category" TEXT,
  "suggested_priority" TEXT,
  "accepted_priority" TEXT,
  "suggested_tags" TEXT[] DEFAULT '{}',
  "accepted_tags" TEXT[] DEFAULT '{}',
  "was_accepted" BOOLEAN NOT NULL,
  "created_at" TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX "ai_tagging_feedback_task_id_idx" ON "ai_tagging_feedback"("task_id");
