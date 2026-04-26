-- ── Recurrence fields on tasks ────────────────────────────────────────────────
ALTER TABLE tasks
  ADD COLUMN IF NOT EXISTS recurrence      VARCHAR,
  ADD COLUMN IF NOT EXISTS recurrence_day  INTEGER,
  ADD COLUMN IF NOT EXISTS recurrence_time VARCHAR(5),
  ADD COLUMN IF NOT EXISTS parent_task_id  UUID REFERENCES tasks(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS tasks_recurrence_idx      ON tasks (recurrence) WHERE recurrence IS NOT NULL;
CREATE INDEX IF NOT EXISTS tasks_parent_task_id_idx  ON tasks (parent_task_id) WHERE parent_task_id IS NOT NULL;

-- ── Invitations ───────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS invitations (
  id            UUID        NOT NULL DEFAULT uuid_generate_v4(),
  org_id        UUID        NOT NULL,
  email         VARCHAR     NOT NULL,
  role          "Role"      NOT NULL DEFAULT 'MEMBER',
  token         UUID        NOT NULL DEFAULT uuid_generate_v4(),
  created_by_id UUID        NOT NULL,
  expires_at    TIMESTAMPTZ NOT NULL,
  accepted_at   TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT invitations_pkey       PRIMARY KEY (id),
  CONSTRAINT invitations_token_key  UNIQUE (token),
  CONSTRAINT invitations_org_fk     FOREIGN KEY (org_id)        REFERENCES organizations(id) ON DELETE CASCADE,
  CONSTRAINT invitations_creator_fk FOREIGN KEY (created_by_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS invitations_token_idx  ON invitations (token);
CREATE INDEX IF NOT EXISTS invitations_org_idx    ON invitations (org_id);
