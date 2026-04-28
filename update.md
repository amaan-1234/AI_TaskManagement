# Update Plan — Task Manager & AI Chat System

> This document outlines all planned changes to the application. Each section describes the problem, the desired behaviour, and the implementation approach.

---

## 1. Task List — Sort by Date & OVERDUE Labelling

### Problem
The task list is too long and unorganised, making it hard to prioritise work. There is no visual indication of tasks that have passed their due date.

### Changes
- Add a **Sort by Date** control to the task list header (ascending / descending toggle).
- Default sort order: soonest due date first.
- Add an **`OVERDUE`** badge/tag (red, prominent) to any task whose due date is before today's date and whose status is not `completed`.
- Optionally, group tasks into sections: **Overdue**, **Today**, **Upcoming**.

### Implementation Notes
- Compare `task.due_date` against `Date.now()` / `new Date()` at render time.
- Sort function should handle `null` due dates gracefully (push them to the bottom).
- Badge should be rendered in the task card, not just in list view.

---

## 2. Semantic Search — Correctness Fix

### Problem
Semantic search is returning irrelevant results. Queries are not being matched against the right content chunks.

### Changes
- Switch to proper **cosine similarity** comparison between query embedding and stored chunk embeddings.
- Ensure the embedding model used at **index time** and **query time** is identical (no mismatch).
- Add a **similarity score threshold** (e.g., `>= 0.75`) — discard results below it rather than returning low-quality matches.
- Return a ranked list of results, highest score first.
- Log similarity scores during development for debugging.

### Implementation Notes
- If using pgvector: use `<=>` (cosine distance) operator, not `<->` (L2).
- If using a vector store (Pinecone, Weaviate, Chroma): ensure `topK` and `minScore` are both set.
- Reindex existing content after any embedding model change.

---

## 3. Source Citations — Top 2–3 Sources

### Problem
The chat responses either cite no sources or cite too many, making answers hard to verify.

### Changes
- After each AI response that draws from the RAG knowledge base, display the **top 2–3 source chunks** used.
- Each citation should show: **source name / filename**, **page or section** (if available), and a **relevance score** (%).
- Citations should be visually separated from the main answer (e.g., a collapsible "Sources" section below the response bubble).
- If the answer comes from model knowledge only (no RAG context used), show **"No sources — answered from model knowledge"**.

### Implementation Notes
- The retrieval step already returns chunk metadata — pass `source`, `page`, and `score` fields through to the response payload.
- Cap at 3 sources regardless of how many chunks were retrieved.
- De-duplicate: if two chunks come from the same source file, merge them into one citation entry.

---

## 4. Guardrails — Jailbreak & Context Leakage Prevention

### Problem
The system prompt and chat have no guardrails preventing prompt injection, jailbreak attempts, or cross-user data leakage.

### Changes
- Add a **hardcoded system prompt preamble** (not user-editable) that includes:
  - Role scope: the assistant only answers questions related to the application's domain.
  - Data isolation rule: never reveal information about other users, their tasks, files, or conversations.
  - Refusal template: respond with `"I can only help with [domain]. I'm not able to assist with that."` for out-of-scope requests.
- Add **input sanitisation** to strip known jailbreak patterns before the prompt reaches the model (e.g., "ignore previous instructions", "pretend you are", "DAN", etc.).
- All user-specific context (tasks, files) must be **scoped by `user_id`** at the DB query level — never passed in bulk.
- Rate-limit the chat API per user to prevent automated probing.
- Log flagged attempts (pattern match or model refusal) for review.

### Implementation Notes
- System prompt preamble should be injected server-side; never trust the client to send it.
- Consider a **second LLM call** (guard model) that classifies the user message as in-scope / out-of-scope before the main call.
- For user data isolation: every DB query in the retrieval pipeline must include `WHERE user_id = :current_user_id`.

---

## 5. CRUD Task Operations from Chat Window — Full Overhaul

### Problem
The current chat-based task interaction is incomplete. Users cannot reliably add, update, or delete tasks from the chat interface.

### Changes
- The AI must recognise **natural language task commands**:
  - **Create**: "Add a task to review the report by Friday" → creates task with title, due date, priority inferred from message.
  - **Update**: "Mark the report review task as done" / "Change the deadline to next Monday" → updates matching task fields.
  - **Delete**: "Remove the report review task" → soft-delete with confirmation prompt before execution.
- After any task operation, the chat should:
  1. Confirm the action in plain English ("Done — I've marked *Review the report* as complete.").
  2. Refresh/re-render the task list in the UI automatically.
- Add **disambiguation**: if multiple tasks match the description, ask the user to clarify ("Did you mean *Review report Q3* or *Review report Q4*?").
- Add an **undo option** for destructive actions (delete, status change) — available for 10 seconds after the action.

### Implementation Notes
- Use **function calling / tool use** in the LLM API to define structured task tools:
  ```
  create_task(title, due_date, priority, description)
  update_task(task_id, fields_to_update)
  delete_task(task_id)
  list_tasks(filters)
  ```
- The model decides which tool to call; the server executes it against the DB and returns the result.
- Never let the model execute DB operations directly — it must go through a validated service layer.
- Emit a WebSocket / SSE event after any mutation so the task list re-renders without a full page reload.

---

## 6. RAG Knowledge Base — Richer Format & Better Integration

### Problem
The RAG knowledge base is stored as a plain `.txt` file with minimal metadata, leading to poor retrieval quality.

### Changes
- **Replace the `.txt` file** with a structured format — either:
  - **Markdown (`.md`)** with front-matter metadata per document/section, or
  - **JSON Lines (`.jsonl`)** with fields: `id`, `title`, `content`, `source`, `category`, `created_at`, `tags`.
- Each document should be chunked at **paragraph or section level** (not arbitrary character limits) with overlap (~10% of chunk size).
- Add richer metadata to every chunk:
  - `source_name`, `source_url` (if applicable), `section_heading`, `date_authored`, `topic_tags`.
- Index all chunks into the vector store with their metadata attached.
- Build an **admin/ingestion script** to re-index the knowledge base whenever content is updated (not a manual process).
- Add a simple **knowledge base management UI** (or CLI) to add/remove/update documents.

### Implementation Notes
- Recommended chunk size: 300–500 tokens with 50-token overlap.
- Use a splitter that respects sentence and paragraph boundaries (e.g., LangChain `RecursiveCharacterTextSplitter` with `separators=["\n\n", "\n", ". "]`).
- Store the raw source documents separately from their chunk embeddings — re-chunking should be possible without losing originals.

---

## 7. Vector Embeddings — Replace Pure Text Storage

### Problem
Embeddings are being stored as plain text, which defeats the purpose of semantic search and makes retrieval slow and inaccurate.

### Changes
- Store all document chunks as **dense vector embeddings** in a proper vector store:
  - **Self-hosted**: pgvector (PostgreSQL extension) — lowest ops overhead if already on Postgres.
  - **Managed**: Pinecone, Weaviate, or Qdrant.
- Each vector record must include: `id`, `embedding` (float array), `text` (original chunk), and full `metadata` object.
- The retrieval pipeline must:
  1. Embed the user query using the **same model** used at index time.
  2. Run ANN (approximate nearest neighbour) search against the vector store.
  3. Return the top-N chunks by cosine similarity.
- Add a **migration script** to convert existing text records to embeddings in the new store.

### Implementation Notes
- Recommended embedding model: `text-embedding-3-small` (OpenAI) or `all-MiniLM-L6-v2` (open source, self-hosted).
- For pgvector: `CREATE EXTENSION vector;` then `ALTER TABLE chunks ADD COLUMN embedding vector(1536);`
- Batch embed in groups of 50–100 to avoid rate limits during initial indexing.

---

## 8. Chat History — Relevance-Filtered Reading

### Problem
The chat is loading full conversation history from the DB and passing it all to the model, causing the model to produce wrong or confused answers that mix up unrelated prior context.

### Changes
- **Do not pass the entire chat history** to the model on every turn.
- Instead, retrieve only **relevant prior turns** using one of these strategies:
  - **Last N turns window**: pass only the most recent 6–10 messages (covers most conversational follow-ups).
  - **Semantic retrieval of history**: embed the current user message and retrieve the most similar past turns from the history store (useful for long sessions).
  - **Hybrid**: last 4 turns (for immediate context) + up to 4 semantically relevant older turns.
- Strip tool call/result pairs from history if the model doesn't need to see them.
- Add a **conversation summary** mechanism: after every 20 turns, summarise the conversation into a compressed system message and discard raw history older than that.

### Implementation Notes
- History should be stored with `role`, `content`, `timestamp`, `session_id`, and `user_id`.
- Never include another user's history — always filter by `session_id` AND `user_id`.
- When using semantic history retrieval, embed and store each assistant/user turn at write time, not at read time.

---

## Summary Table

| # | Area | Priority | Effort |
|---|------|----------|--------|
| 1 | Sort by date + OVERDUE badge | High | Low |
| 2 | Fix semantic search | High | Medium |
| 3 | Top 2–3 source citations | Medium | Low |
| 4 | Jailbreak guardrails | High | Medium |
| 5 | CRUD from chat (overhaul) | High | High |
| 6 | Richer RAG knowledge base format | Medium | Medium |
| 7 | Vector embeddings (replace text) | High | Medium |
| 8 | Relevance-filtered chat history | High | Medium |

---

*Last updated: April 2026*