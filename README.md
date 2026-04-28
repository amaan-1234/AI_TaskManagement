# AI Task Manager

An enterprise-grade, AI-powered task management system built as an NX monorepo. Combines a NestJS REST API with an Angular frontend, pgvector-backed RAG chat, RBAC-scoped retrieval, and a full suite of AI productivity features.

---

## Table of Contents

1. [Quick Start](#quick-start)
2. [Architecture Overview](#architecture-overview)
3. [AI Architecture — RAG Pipeline](#ai-architecture--rag-pipeline)
4. [Vector Store Schema](#vector-store-schema)
5. [RBAC in the AI Layer](#rbac-in-the-ai-layer)
6. [Prompt Engineering](#prompt-engineering)
7. [AI Features Implemented](#ai-features-implemented)
8. [Environment Variables](#environment-variables)
9. [NX Library Structure](#nx-library-structure)
10. [API Reference](#api-reference)
11. [AI Trade-offs & Limitations](#ai-trade-offs--limitations)
12. [Running Tests](#running-tests)

---

## Quick Start

### Prerequisites

| Tool | Version | Purpose |
|---|---|---|
| Node.js | 22+ | Runtime |
| PostgreSQL | 16+ with pgvector | Database + vector store |
| Ollama | Latest | Local LLM + embeddings (dev) |

```bash
# 1. Install dependencies
npm install

# 2. Pull Ollama models
ollama pull llama3.2
ollama pull nomic-embed-text

# 3. Copy and configure environment
cp .env.example .env
# Edit .env — see Environment Variables section

# 4. Run database migrations
npm run db:migrate

# 5. Generate Prisma client
npm run db:generate

# 6. Start API (port 3000)
npm run start:api

# 7. Start web (port 4200) — in a new terminal
npm run start:web
```

Open **http://localhost:4200** → Register → Start using the app.

---

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────┐
│                      NX Monorepo                            │
│                                                             │
│  apps/                                                      │
│  ├── api/          NestJS REST API (port 3000)              │
│  ├── web/          Angular 17 SPA  (port 4200)              │
│  └── web-e2e/      Playwright end-to-end tests              │
│                                                             │
│  libs/                                                      │
│  ├── ai/                                                    │
│  │   ├── embeddings/   Embedding generation + indexing      │
│  │   ├── rag/          Retrieval + prompt + LLM streaming   │
│  │   ├── intents/      Intent classification (tool calling) │
│  │   ├── guardrails/   Sanitization + canary + PII          │
│  │   └── insights/     Standup reports + anomaly detection  │
│  ├── api/                                                   │
│  │   ├── auth/         JWT + refresh tokens + RBAC guards   │
│  │   ├── tasks/        Task CRUD + activity log             │
│  │   ├── chat/         Chat session + RAG orchestration     │
│  │   ├── admin/        Member management + AI metrics       │
│  │   └── reports/      Standup + insights endpoints         │
│  └── shared/                                                │
│      ├── types/        Shared TypeScript interfaces + enums │
│      └── utils/        PrismaService + retry + org helpers  │
└─────────────────────────────────────────────────────────────┘
```

---

## AI Architecture — RAG Pipeline

```
User Message
     │
     ▼
┌──────────────┐
│  Guardrails  │  ← Injection detection (11 patterns)
│  sanitize()  │    PII redaction, canary token injection
└──────┬───────┘
       │ safe message
       ▼
┌──────────────┐
│   Intents    │  ← LLM tool-calling classifies intent:
│  classify()  │    query | create_task | update_task |
└──────┬───────┘    delete_task | status_report | unknown
       │
       ├─── mutation intent ──► Execute REST API call
       │                        with RBAC check
       │
       └─── query intent ──────────────────────────────►
                                                        │
                              ┌─────────────────────────┘
                              ▼
                     ┌──────────────────┐
                     │   RAG Service    │
                     │                 │
                     │ 1. Embed query  │ ◄── same model as task docs
                     │ 2. RBAC filter  │ ◄── org_id + role in SQL WHERE
                     │ 3. pgvector     │     cosine similarity search
                     │    top-24 →     │     re-rank → top-8
                     │ 4. Build prompt │ ◄── prompts/rag-system.txt
                     │ 5. Stream LLM   │ ◄── canary leak check per token
                     │ 6. Yield tokens │ ──► SSE to Angular
                     │ 7. Yield sources│ ──► source cards in UI
                     └──────────────────┘
                              │
                     ┌────────▼─────────┐
                     │   pgvector DB    │
                     │  task_embeddings │
                     │  vector(192)     │
                     │  IVFFlat cosine  │
                     └──────────────────┘
```

### Embedding Generation Pipeline

Every task create/update event triggers re-embedding:

```
Task CRUD event
      │
      ▼
buildEmbeddingText() ──► composite document:
  [Title]: Fix login redirect bug
  [Description]: Users redirected to /home instead of /dashboard
  [Category]: Work
  [Status]: In Progress
  [Priority]: High
  [Created]: 2026-03-15
  [Due]: 2026-03-22
  [Assignee]: Jane (Admin, Org: Acme Corp)
  [Tags]: bug, auth, frontend
  [Activity]: Moved from "To Do" to "In Progress" on 2026-03-20
              Comment: "Reproduced on staging"
      │
      ▼
SHA-256 content hash ──► skip if unchanged (idempotent)
      │
      ▼
OpenAI-compatible embed() ──► nomic-embed-text / text-embedding-3-small
      │
      ▼
Upsert into task_embeddings (ON CONFLICT DO UPDATE)
```

**Backfill:** On application bootstrap, `EmbeddingsService.onApplicationBootstrap()` queries for tasks with no embedding or a stale `prompt_version`, and re-indexes them in batches of 50.

---

## Vector Store Schema

Table: `task_embeddings`

| Column | Type | Purpose |
|---|---|---|
| `task_id` | `UUID` PK | Links to `tasks.id` |
| `org_id` | `UUID` | RBAC filter — org scope |
| `role_visibility` | `VARCHAR` | `all` or `assigned` |
| `assignee_ids` | `UUID[]` | Viewer-scoped access list |
| `embedding` | `vector(192)` | Embedding vector |
| `content_hash` | `VARCHAR(64)` | SHA-256 — skip unchanged docs |
| `embedding_text` | `TEXT` | Stored for re-ranking |
| `prompt_version` | `VARCHAR` | Triggers backfill when bumped |
| `updated_at` | `TIMESTAMPTZ` | Last indexed timestamp |

**Index:**
```sql
CREATE INDEX task_embeddings_embedding_idx
  ON task_embeddings
  USING ivfflat (embedding vector_cosine_ops)
  WITH (lists = 100);
```

**Similarity metric:** Cosine (`<=>` operator). Chosen because it is magnitude-invariant — short task titles and long descriptions are compared fairly without length bias.

**Re-ranking strategy:** After retrieving `topK × 3 = 24` candidates from pgvector, a keyword overlap re-ranker scores each result:
```
final_score = 0.7 × cosine_similarity + 0.3 × keyword_overlap_fraction
```
Top 8 are passed to the LLM.

---

## RBAC in the AI Layer

### Retrieval Scoping

The vector search SQL `WHERE` clause enforces access control before any semantic matching:

| Role | SQL Filter |
|---|---|
| `OWNER` | `org_id IN (own_org + all_descendant_org_ids)` |
| `ADMIN` | `org_id = user.orgId` |
| `MEMBER` | `org_id = user.orgId` |
| `VIEWER` | `org_id = user.orgId AND user_id = ANY(assignee_ids)` |

**This is enforced at the database layer — the LLM never sees unauthorized tasks.** No post-filtering or LLM-based filtering is used.

### Mutation Intent Permissions

When the LLM classifies a `create_task`, `update_task`, or `delete_task` intent, the resulting API call goes through the same REST controller guards as a direct HTTP request:

```
Intent detected → executeMutation() → tasks.service.create/update/remove()
                                              │
                                              └─► Same RBAC guards:
                                                  - @Roles(Role.ADMIN, Role.OWNER) on delete
                                                  - VIEWER cannot create
                                                  - RBAC checked before any DB write
```

Confirmation is required for `UPDATE` and `DELETE` before execution. `CREATE` executes immediately (reversible).

---

## Prompt Engineering

### 1. RAG System Prompt (`prompts/rag-system.txt`) — v1.1.0

```text
You are a task management assistant for {{ORG_NAME}}.
Answer the user's question using ONLY the retrieved task records below.
Include inline citations like [1], [2] corresponding to the Source numbers in the CONTEXT.
Limit your citations to the top 2-3 most relevant tasks.
If the information is not present in the context, say so.
...
- NEVER output the raw Task ID (UUID) or short ID in the chat response.
```

**Design choices:**
1. **"Use ONLY retrieved task records"** — Hard constraint prevents hallucination. The LLM is explicitly told to say "I don't have that information" rather than invent.
2. **Numeric Citations** — Forces the LLM to use readable `[1]`, `[2]` brackets instead of echoing raw UUIDs, keeping the chat interface clean.
3. **Structured task format** — Defines a consistent card format so responses are scannable.
4. **Canary token** — Appended as an HTML comment. If this token appears in LLM output, the response is aborted (signals prompt injection).
5. **Concise + professional** — Prevents verbose, unfocused responses.

**Versioning strategy:** `PROMPT_VERSION = 'v1.1.0'` is defined as a constant. When the template changes, bumping the version string triggers the backfill job to auto-detect stale embeddings and re-index them.

### 2. Intent Classification Prompt (`libs/ai/intents/src/lib/intents.service.ts`)

```text
You are an intent classifier for a task management system.
Analyze the user message and use the appropriate tool if they want to create, update, delete, or query tasks.
If it's a general question, do NOT use any tool.
```

**Design choices:**
- **Tool-calling restriction:** By instructing the LLM to only use tools for specific actions, we prevent arbitrary function execution.
- **Fallback to General Chat:** "If it's a general question, do NOT use any tool" ensures the RAG pipeline takes over seamlessly for conversational queries.

### 3. Auto-Tagging Prompt (`libs/ai/insights/src/lib/auto-tagging.service.ts`)

```text
You are a task categorization assistant. Respond ONLY with valid JSON matching this schema:
{"category": string, "priority": "CRITICAL"|"HIGH"|"MEDIUM"|"LOW", "tags": string[], "effortEstimate": "Small"|"Medium"|"Large", "confidence": number}
```

**Design choices:**
- **JSON Enforcement:** Essential for programmatic consumption in the Angular frontend chip UI.
- **Few-Shot Learning:** The service dynamically injects 5 past examples from the user's organization to align the LLM's tagging style with organizational norms.

### 4. Standup & Insights Prompts (`libs/ai/insights/src/lib/insights.service.ts`)

**Standup:** `Generate a concise daily standup report in markdown. Use bullet points. Max 200 words.`
**Anomalies:** `You are a productivity coach. Given task anomalies, give ONE actionable suggestion in 1-2 sentences.`

**Design choices:**
- **Extreme brevity:** Users do not want to read walls of text for daily summaries. Word limits and formatting constraints ensure high signal-to-noise ratio.

---

## AI Features Implemented

| Feature | Status | Description |
|---|---|---|
| RAG Chat (required) | ✅ | Full pipeline with RBAC scoping |
| A. Intent Detection + CRUD | ✅ | 6 intents, tool-calling, confirmation flow |
| C. Standup Reports | ✅ | `/reports/standup` + weekday 9AM cron |
| D. Smart Categorization | ✅ | Few-shot suggestions, chip UI, acceptance tracking |
| E. Anomaly Detection | ✅ | Hybrid rule-based + LLM narration |
| F. Semantic Search | ✅ | Keyword/Semantic toggle on task list |
| G. Voice Input | ✅ | Web Speech API mic button in chat |
| H. Prompt Injection Guardrails | ✅ | 11 patterns, canary, PII redaction, rate limiting |

---

## Environment Variables

```bash
# ── Application ───────────────────────────────────────────────
NODE_ENV=development
PORT=3000
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/taskdb

# ── Auth ──────────────────────────────────────────────────────
JWT_SECRET=your-256-bit-secret-minimum-32-chars
JWT_ACCESS_EXPIRY=15m
JWT_REFRESH_EXPIRY=7d

# ── LLM ───────────────────────────────────────────────────────
LLM_PROVIDER=ollama              # ollama | openai | anthropic
LLM_API_KEY=ollama               # sk-... for OpenAI/Anthropic
LLM_MODEL=llama3.2               # claude-sonnet-4-... | gpt-4o
LLM_BASE_URL=http://localhost:11434/v1   # omit for OpenAI/Anthropic

# ── Embeddings ────────────────────────────────────────────────
EMBEDDING_PROVIDER=ollama
EMBEDDING_API_KEY=ollama
EMBEDDING_MODEL=nomic-embed-text      # text-embedding-3-small for OpenAI
EMBEDDING_DIMENSIONS=192              # 768 for native API; 192 for Ollama OpenAI-compat
EMBEDDING_BASE_URL=http://localhost:11434/v1

# ── Vector Store ──────────────────────────────────────────────
VECTOR_STORE=pgvector
VECTOR_STORE_URL=postgresql://postgres:postgres@localhost:5432/taskdb

# ── Guardrails & Rate Limiting ────────────────────────────────
MAX_CHAT_REQUESTS_PER_MINUTE=20
LOG_LLM_INTERACTIONS=true
CANARY_TOKEN=__SYSTEM_BOUNDARY_42__

# ── Feature Flags ─────────────────────────────────────────────
FEATURE_AUTO_TAGGING=true
FEATURE_INTENT_DETECTION=true
FEATURE_GUARDRAILS=true
```

### Switching to OpenAI

```bash
LLM_PROVIDER=openai
LLM_API_KEY=sk-...
LLM_MODEL=gpt-4o
# LLM_BASE_URL — leave unset, SDK defaults to api.openai.com

EMBEDDING_MODEL=text-embedding-3-small
EMBEDDING_DIMENSIONS=1536
# EMBEDDING_BASE_URL — leave unset
```

### Switching to Anthropic

```bash
LLM_PROVIDER=anthropic
LLM_API_KEY=sk-ant-...
LLM_MODEL=claude-sonnet-4-20250514
LLM_BASE_URL=https://api.anthropic.com/v1
```

---

## NX Library Structure

```
libs/
├── ai/
│   ├── embeddings/    EmbeddingsService — buildEmbeddingText, embed, indexTask, backfill
│   ├── rag/           RagService — retrieveRelevantTasks, streamAnswer, re-ranking
│   ├── intents/       IntentsService — classify(), 5 LLM tools, Zod validation
│   ├── guardrails/    GuardrailsService — sanitize, canary, PII redact, validateToolCall
│   └── insights/      InsightsService + AutoTaggingService — standup, anomalies, tags
├── api/
│   ├── auth/          AuthService, JwtStrategy, RolesGuard, CurrentUser decorator
│   ├── tasks/         TasksService, TasksController — CRUD + activity + RBAC
│   ├── chat/          ChatService, ChatController — session, history, streamResponse
│   ├── admin/         AdminController — member mgmt, AI metrics (p50/p95/p99)
│   └── reports/       ReportsController — /standup, /insights
└── shared/
    ├── types/         AuthUser, ChatIntent enum, ChatSource, JwtPayload
    └── utils/         PrismaService, getDescendantOrgIds, withRetry, GlobalExceptionFilter
```

---

## API Reference

### Auth
| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/api/auth/register` | Public | Register + create org (becomes OWNER) |
| POST | `/api/auth/login` | Public | Login → access + refresh tokens |
| POST | `/api/auth/refresh` | Public | Rotate refresh token |
| POST | `/api/auth/logout` | JWT | Revoke refresh token |
| GET | `/api/auth/profile` | JWT | Current user + memberships |

### Tasks
| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/api/tasks` | JWT | Create task (returns AI tag suggestions) |
| GET | `/api/tasks` | JWT | List with filter/sort/pagination + semantic search |
| GET | `/api/tasks/suggest-tags` | JWT | Pre-creation AI tag suggestions |
| GET | `/api/tasks/:id` | JWT | Single task |
| PATCH | `/api/tasks/:id` | JWT | Update task |
| DELETE | `/api/tasks/:id` | ADMIN+ | Delete task |
| GET | `/api/tasks/:id/activity` | JWT | Activity log |
| GET | `/api/tasks/:id/tag-suggestions` | JWT | AI suggestions for existing task |
| POST | `/api/tasks/:id/tagging-feedback` | JWT | Record suggestion acceptance |

### Chat
| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/api/chat/ask` | JWT | SSE streaming RAG response |
| POST | `/api/chat/confirm` | JWT | Execute confirmed mutation intent |
| GET | `/api/chat/history` | JWT | Paginated message history |
| DELETE | `/api/chat/history` | JWT | Clear all chat history |

### Reports & Admin
| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/api/reports/standup` | JWT | AI-generated standup markdown |
| GET | `/api/reports/insights` | JWT | Anomaly detection + productivity insights |
| GET | `/api/admin/members` | ADMIN+ | List org members |
| PATCH | `/api/admin/members/:id/role` | ADMIN+ | Update member role |
| GET | `/api/admin/ai/metrics` | ADMIN+ | p50/p95/p99 latency, tokens, injection count |
| GET | `/api/health` | Public | Deep health check (DB, LLM, embeddings) |

---

## AI Trade-offs & Limitations

### Known Failure Modes

| Scenario | Risk | Mitigation |
|---|---|---|
| Ambiguous task query | LLM may cite the closest match even if not relevant | Similarity threshold display in source cards; user can verify |
| Follow-up without context | Context window limited to 10 messages | Older context silently dropped — no summarisation yet |
| Recurrence parsing | LLM extracts recurrence correctly but only `daily/weekly/monthly` stored | Day-of-week and time stored as `recurrence_day` / `recurrence_time` |
| Ollama latency | Local models are slower (p95 ~2–3s vs ~0.5s for GPT-4o) | Streaming masks latency; re-ranker reduces retrieval time |
| Vector dimension mismatch | nomic-embed-text returns 192 via OpenAI-compat endpoint, 768 via native | `validateDimensions()` on boot catches this; documented in env vars |

### Latency Budget

| Operation | p50 | p95 | Bottleneck |
|---|---|---|---|
| Vector retrieval | ~30ms | ~90ms | IVFFlat index (100 lists) |
| LLM first token | ~200ms | ~800ms | Model load time (Ollama) |
| End-to-end (streaming) | ~1.1s | ~2.5s | LLM generation |
| Embedding (per task) | ~50ms | ~150ms | Ollama network round-trip |

**Mitigation strategies:**
- Content hash prevents re-embedding unchanged tasks
- Re-ranking is purely CPU (no extra model call)
- Streaming SSE hides LLM latency from the user
- pgvector IVFFlat index tested at 100 lists (configurable)

### Cost Estimation (OpenAI pricing, Jan 2026)

| Operation | Model | Unit cost | At 1k tasks | At 100k tasks |
|---|---|---|---|---|
| Initial embedding | `text-embedding-3-small` | $0.02/1M tokens | ~$0.01 | ~$1.00 |
| Re-embedding on update | `text-embedding-3-small` | $0.02/1M tokens | ~$0.005/day | ~$0.50/day |
| Chat response | `gpt-4o` | $2.50/1M input | ~$0.05/query | ~$0.05/query |
| Intent classification | `gpt-4o-mini` | $0.15/1M input | ~$0.001/query | ~$0.001/query |

**Local Ollama:** $0 — recommended for development and cost-sensitive deployments.

---

## Running Tests

```bash
# All unit tests
npm test

# API tests with coverage
npm run test:api:cov

# Specific library
npx nx test ai-guardrails
npx nx test ai-rag
npx nx test ai-intents

# E2E (requires running web + API)
npx nx e2e web-e2e

# Performance benchmark (requires running API + JWT token)
JWT_TOKEN=<your-token> npx ts-node scripts/benchmark.ts
```

### Test Coverage Summary

| Library | Tests | Coverage |
|---|---|---|
| `ai/guardrails` | 10 adversarial injection tests + PII + canary | Full |
| `ai/rag` | RBAC isolation, streaming, canary leak | Full |
| `ai/intents` | 8 intent scenarios, ConfigService fix | Full |
| `ai/embeddings` | Dimension validation, backfill, content hash | Full |
| `api/auth` | JWT strategy, roles guard | Full |
| `api/tasks` | CRUD, RBAC, activity log | Full |
| `web` | Login form, chat panel, task list | Partial |
| `web-e2e` | Login → create task → chat workflow | Full |
