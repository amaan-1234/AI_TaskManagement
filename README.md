# AI-Powered Secure Task Management System

A full-stack NX monorepo featuring JWT-based RBAC, a RAG-powered chat module, semantic task search, intent-driven CRUD, smart auto-tagging, and prompt injection guardrails.

## Quick Start (3 commands)

```bash
# 1. Copy environment config and add your API keys
cp .env.example .env   # then edit .env with your keys

# 2. Start Postgres + Redis
docker compose up -d

# 3. Run the migration and start both apps
npm run db:push && npm run start:api   # terminal 1
npm run start:web                       # terminal 2
```

Visit `http://localhost:4200` (frontend) and `http://localhost:3000/api/docs` (Swagger).

---

## AI Architecture

### RAG Pipeline (end-to-end)

```
User Question
     │
     ▼
[Angular Chat Panel]
     │  POST /api/chat/ask (Bearer JWT)
     ▼
[GuardrailsService]  ← strip injection patterns, check canary
     │
     ▼
[EmbeddingsService]  ← embed query with text-embedding-3-small
     │
     ▼
[pgvector — ivfflat cosine index]
  WHERE org_id = $user.orgId          ← RBAC enforced HERE
    AND (role = ADMIN OR user in assignee_ids OR visibility = 'all')
  ORDER BY embedding <=> $queryVec
  LIMIT 8
     │
     ▼
[RagService] ← build augmented prompt with CONTEXT block
     │
     ▼
[Anthropic claude-sonnet-4-20250514]  ← SSE streamed response
     │
     ▼
[ChatController] ← stream tokens via SSE to Angular
     │
     ▼
[Chat Panel] ← signals-based token appending + source cards
```

### Embedding Generation

Every task `CREATE` or `UPDATE` emits a `TaskUpdatedEvent`. The `EmbeddingsService` listener:
1. Builds a composite text string (title + description + status + category + tags + activity log)
2. Computes a SHA-256 **content hash** — skips re-embedding if unchanged
3. Calls `text-embedding-3-small` (1536d)
4. Upserts into `task_embeddings` via raw SQL with the pgvector `vector` type

Startup backfill: tasks missing embeddings are backfilled in batches of 50 with 1s delays.

### Prompt Templates

All prompts are version-controlled in [`prompts/`](prompts/):
- `prompts/rag-system.txt` — RAG system prompt (v1.0.0)
- `prompts/auto-tag-system.txt` — Auto-tagging system prompt (v1.0.0)

Each LLM interaction records `prompt_version` in `llm_logs` for quality correlation.

---

## Vector Store Schema

```sql
CREATE TABLE task_embeddings (
  id              UUID PRIMARY KEY,
  task_id         UUID UNIQUE NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  org_id          UUID NOT NULL,
  role_visibility TEXT NOT NULL DEFAULT 'all',  -- 'all' | 'assigned'
  assignee_ids    UUID[],
  embedding       vector(1536),                 -- pgvector column
  content_hash    TEXT NOT NULL,                -- SHA-256, used for dedup
  embedding_text  TEXT NOT NULL,                -- composite text that was embedded
  prompt_version  TEXT NOT NULL DEFAULT 'v1.0.0',
  created_at      TIMESTAMP,
  updated_at      TIMESTAMP
);

-- IVFFlat index for cosine similarity (100 lists, tunable for scale)
CREATE INDEX ON task_embeddings
  USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);
```

Similarity metric: **cosine distance** (`<=>` operator in pgvector).

---

## RBAC in the AI Layer

### Retrieval Scoping

RBAC is enforced **at the database query level**, before any data reaches the LLM:

| Role | What they can retrieve |
|------|------------------------|
| VIEWER | Only tasks where their `user_id` is in `assignee_ids` |
| MEMBER | All tasks with `role_visibility = 'all'` in their org, plus their assigned |
| ADMIN | All tasks in their org |
| OWNER | All tasks in org + child orgs |

The LLM **never** makes authorization decisions.

### Mutation Intent Permission Checks

When the AI detects a `create_task`, `update_task`, or `delete_task` intent:
1. A confirmation prompt is returned first — the user must explicitly confirm
2. On confirmation, the existing `TasksService` methods are called with the authenticated `AuthUser`
3. `TasksService` enforces the same RBAC rules as the REST API (VIEWER read-only, MEMBER own tasks, etc.)
4. Tool call parameters are validated against Zod schemas **before** any DB operation

---

## Prompt Engineering

### RAG System Prompt Design Choices

```
You are a task management assistant for {{ORG_NAME}}.
Answer using ONLY retrieved task records.
```

- **Grounding instruction**: "ONLY" prevents hallucination — the LLM must cite task IDs
- **Canary token** embedded in HTML comment: detects prompt leakage
- **Action guardrail**: confirms before mutations — prevents accidental CRUD
- **Version**: `v1.0.0` logged per interaction for regression tracking

### Auto-Tagging Prompt Design

- **Few-shot examples** from the user's own org (up to 5) improve relevance over zero-shot
- **Structured JSON output** enforced via system prompt schema — no parsing ambiguity
- **Confidence score** allows the UI to show/hide suggestions adaptively

---

## AI Trade-offs & Limitations

### Known Failure Modes

| Scenario | Behavior | Mitigation |
|---|---|---|
| Query with no matching tasks | "I don't have that information" | Explicit fallback in system prompt |
| Ambiguous follow-up questions | May mis-resolve from context | 5-exchange rolling window helps; history persisted |
| Hallucinated task IDs | Possible if model ignores grounding | "ONLY" instruction + citation requirement |
| Low-similarity retrievals | Wrong tasks returned | Top-8 with cosine > 0.7 threshold recommended |

### Latency

- Embedding call: ~200–400ms (OpenAI API)
- pgvector query: <50ms on 10k tasks (IVFFlat)
- LLM first token: ~500–1500ms (claude-sonnet-4)
- **Total P95**: ~2–3s to first streamed token

Mitigation: SSE streaming starts as soon as the first token arrives — perceived latency is low.

### Cost Estimate at Scale

| Component | Unit | Cost/month @ 1000 DAU |
|---|---|---|
| Embeddings (re-embed on update, ~5 tasks/day/user) | $0.02/1M tokens | ~$3 |
| Chat queries (avg 10 turns/day, 2k tokens/turn) | $3/1M input, $15/1M output | ~$270 |
| **Total** | | **~$273/month** |

---

## API Documentation

Swagger UI: `http://localhost:3000/api/docs`

Key endpoints:
- `POST /api/auth/register` — create user + org
- `POST /api/auth/login` — returns JWT access + refresh tokens
- `POST /api/chat/ask` — SSE stream (RAG + intent detection)
- `GET /api/chat/history` — paginated conversation history
- `GET /api/reports/insights` — AI productivity insights
- `GET /api/reports/standup` — daily standup report
- `GET /api/admin/ai/metrics` — LLM usage stats (Admin+)

---

## Project Structure

```
apps/
  api/           NestJS backend
    src/
      auth/      JWT + RBAC guards + refresh token rotation
      tasks/     Task CRUD + activity log
      chat/      SSE chat endpoint + session management
      ai/        Embeddings, RAG, intents, guardrails, insights
      admin/     AI metrics dashboard endpoint
      reports/   Standup + insights endpoints
      prisma/    Prisma service + schema
  web/           Angular 21 frontend
    src/app/
      core/      Auth service, tasks service, chat service, guards
      features/  Auth pages, task list, task detail, dashboard, chat panel

libs/
  shared/types/  Shared DTOs, enums, interfaces

prompts/         Version-controlled LLM prompt templates
docker/          init.sql for pgvector extension
```

---

## Testing

```bash
# Unit tests with coverage
npm run test:api:cov

# TypeScript type check
npx tsc --project apps/api/tsconfig.json --noEmit
```

Test suite covers:
- `RolesGuard` — all 4 role levels, hierarchy enforcement
- `TasksService` — RBAC scoping in `findAll`, VIEWER restrictions, delete permissions
- `GuardrailsService` — 10 known injection patterns, canary detection, PII redaction
- `EmbeddingsService` — composite text building, field omission for nulls
