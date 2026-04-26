-- nomic-embed-text outputs 768 dimensions; the schema is already correct at vector(768).
-- This migration ensures the IVFFlat index exists with the right cosine-ops config.

CREATE INDEX IF NOT EXISTS task_embeddings_embedding_idx
  ON task_embeddings USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);
