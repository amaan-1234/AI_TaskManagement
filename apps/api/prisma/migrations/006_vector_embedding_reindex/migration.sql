-- Re-index script: wipe all task embeddings so the application's
-- backfill-on-boot logic re-creates them with the current model and dimensions.
-- Run this migration whenever you change EMBEDDING_MODEL or EMBEDDING_DIMENSIONS.
-- The application will re-embed all tasks in batches of 50 on next startup.

TRUNCATE TABLE task_embeddings;

-- Recreate the index with the correct dimension (set lists proportional to row count).
DROP INDEX IF EXISTS task_embeddings_embedding_idx;
CREATE INDEX task_embeddings_embedding_idx
  ON task_embeddings USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);
