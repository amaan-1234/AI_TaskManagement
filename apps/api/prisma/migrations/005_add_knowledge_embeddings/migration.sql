-- Knowledge base documents: chunked text with pgvector embeddings.
-- Dimensions match EMBEDDING_DIMENSIONS env var (default 192 for nomic-embed-text via Ollama).

CREATE TABLE IF NOT EXISTS knowledge_embeddings (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_file     TEXT NOT NULL,
  source_name     TEXT NOT NULL,
  section_heading TEXT,
  date_authored   TEXT,
  topic_tags      TEXT[] NOT NULL DEFAULT '{}',
  chunk_index     INTEGER NOT NULL DEFAULT 0,
  chunk_text      TEXT NOT NULL,
  embedding       vector(192),
  content_hash    TEXT NOT NULL,
  prompt_version  TEXT NOT NULL DEFAULT 'v1.0.0',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE (source_file, chunk_index)
);

CREATE INDEX IF NOT EXISTS knowledge_embeddings_embedding_idx
  ON knowledge_embeddings USING ivfflat (embedding vector_cosine_ops) WITH (lists = 50);

CREATE INDEX IF NOT EXISTS knowledge_embeddings_source_idx
  ON knowledge_embeddings (source_file);
